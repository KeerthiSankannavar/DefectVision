"""
DEFECTVISION Python Vision Microservice
Supports:
  1. Trained YOLO (.pt) object/defect detection when YOLO_MODEL_PATH is configured.
  2. OpenCV feature-based alignment (ORB + RANSAC homography) and visual difference
     detection as a transparent fallback (never generates fake confidence scores).
Can be executed either as a CLI script or as a FastAPI HTTP microservice.
"""

import argparse
import json
import os
import sys
import uuid
from typing import Any, Dict, List, Optional, Tuple

try:
    import cv2  # type: ignore
    import numpy as np  # type: ignore
except ImportError as exc:
    cv2 = None  # type: ignore
    np = None  # type: ignore
    IMPORT_ERROR = str(exc)
else:
    IMPORT_ERROR = None


def align_images_orb(ref_img: "np.ndarray", actual_img: "np.ndarray") -> Tuple["np.ndarray", bool]:
    """Align actual_img onto ref_img using ORB keypoints + RANSAC homography."""
    h, w = ref_img.shape[:2]
    actual_resized = cv2.resize(actual_img, (w, h), interpolation=cv2.INTER_AREA)

    gray_ref = cv2.cvtColor(ref_img, cv2.COLOR_BGR2GRAY)
    gray_act = cv2.cvtColor(actual_resized, cv2.COLOR_BGR2GRAY)

    orb = cv2.ORB_create(1500)
    kp1, des1 = orb.detectAndCompute(gray_ref, None)
    kp2, des2 = orb.detectAndCompute(gray_act, None)

    if des1 is None or des2 is None or len(kp1) < 12 or len(kp2) < 12:
        return actual_resized, False

    matcher = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    matches = matcher.match(des1, des2)
    matches = sorted(matches, key=lambda m: m.distance)

    good = matches[: max(20, int(len(matches) * 0.25))]
    if len(good) < 12:
        return actual_resized, False

    src_pts = np.float32([kp2[m.trainIdx].pt for m in good]).reshape(-1, 1, 2)
    dst_pts = np.float32([kp1[m.queryIdx].pt for m in good]).reshape(-1, 1, 2)

    homography, mask = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
    if homography is None:
        return actual_resized, False

    # Reject extreme perspective warps
    det = np.linalg.det(homography[:2, :2])
    if det < 0.5 or det > 2.0:
        return actual_resized, False

    aligned = cv2.warpPerspective(
        actual_resized,
        homography,
        (w, h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REPLICATE,
    )
    return aligned, True


def compute_difference_map(
    ref_img: "np.ndarray",
    aligned_actual: "np.ndarray",
    sensitivity: int = 32,
    min_area_ratio: float = 0.00018,
) -> Tuple[float, List[Dict[str, Any]], "np.ndarray"]:
    """Compute real pixel-level difference regions and translucent heatmap overlay."""
    h, w = ref_img.shape[:2]
    total_pixels = float(h * w)

    ref_blur = cv2.GaussianBlur(ref_img, (5, 5), 0)
    act_blur = cv2.GaussianBlur(aligned_actual, (5, 5), 0)

    # Combine BGR and LAB lightness deltas for industrial surface sensitivity
    diff_bgr = cv2.absdiff(ref_blur, act_blur)
    diff_gray = np.max(diff_bgr, axis=2)

    ref_lab = cv2.cvtColor(ref_blur, cv2.COLOR_BGR2LAB)
    act_lab = cv2.cvtColor(act_blur, cv2.COLOR_BGR2LAB)
    diff_l = cv2.absdiff(ref_lab[:, :, 0], act_lab[:, :, 0])

    combined = np.maximum(diff_gray, diff_l)
    _, thresh = cv2.threshold(combined, max(12, min(120, sensitivity)), 255, cv2.THRESH_BINARY)

    kernel_open = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    kernel_close = cv2.getStructuringElement(cv2.MORPH_RECT, (11, 11))
    cleaned = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, kernel_open)
    cleaned = cv2.morphologyEx(cleaned, cv2.MORPH_CLOSE, kernel_close)
    cleaned = cv2.dilate(cleaned, kernel_open, iterations=1)

    changed_pixels = float(np.count_nonzero(cleaned))
    diff_pct = round((changed_pixels / total_pixels) * 100.0, 2) if total_pixels > 0 else 0.0

    contours, _ = cv2.findContours(cleaned, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    min_area = max(36.0, total_pixels * min_area_ratio)

    regions: List[Dict[str, Any]] = []
    for cnt in contours:
        area = cv2.contourArea(cnt)
        if area < min_area:
            continue
        x, y, bw, bh = cv2.boundingRect(cnt)
        # Skip giant full-frame / whole-bottle contours caused by global alignment variance
        if (bw * bh) / total_pixels > 0.42 or (bw / w > 0.68 and bh / h > 0.68):
            continue
        regions.append(
            {
                "id": f"reg_{uuid.uuid4().hex[:8]}",
                "source": "opencv_diff",
                "bbox": {
                    "x": round(x / w, 4),
                    "y": round(y / h, 4),
                    "width": round(bw / w, 4),
                    "height": round(bh / h, 4),
                },
                "pixelArea": int(area),
                "classification": "Unclassified Visual Difference",
                "confidence": None,
                "severity": None,
                "status": "pending",
                "reviewerNotes": "",
                "createdBy": "OpenCV Difference Engine",
            }
        )

    regions.sort(key=lambda r: r["pixelArea"], reverse=True)

    # Create localized RGBA contour overlay (Crimson #EF4444 & Gold #F59E0B strictly inside defect clusters)
    localized_mask = np.zeros((h, w), dtype=np.uint8)
    for r in regions:
        bx = max(0, int(r["bbox"]["x"] * w))
        by = max(0, int(r["bbox"]["y"] * h))
        bx2 = min(w, int((r["bbox"]["x"] + r["bbox"]["width"]) * w))
        by2 = min(h, int((r["bbox"]["y"] + r["bbox"]["height"]) * h))
        localized_mask[by:by2, bx:bx2] = cleaned[by:by2, bx:bx2]

    overlay = np.zeros((h, w, 4), dtype=np.uint8)
    mask_bool = localized_mask > 0
    overlay[mask_bool] = [68, 68, 239, 92]  # BGRA crimson #EF4444 subtle interior
    high_mask = combined > min(255, int(sensitivity * 2.1))
    overlay[high_mask & mask_bool] = [11, 158, 245, 138]  # BGRA gold #F59E0B core

    edge_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
    eroded_loc = cv2.erode(localized_mask, edge_kernel, iterations=1)
    edge_mask = (localized_mask > 0) & (eroded_loc == 0)
    overlay[edge_mask] = [11, 158, 245, 225]  # Crisp contour outline

    return diff_pct, regions, overlay


def run_yolo_inference(
    aligned_actual: "np.ndarray",
    model_path: str,
    conf_threshold: float = 0.25,
) -> Optional[Tuple[str, List[Dict[str, Any]]]]:
    """Run trained YOLO model inference if ultralytics and weights file are available."""
    if not model_path or not os.path.exists(model_path):
        return None
    try:
        from ultralytics import YOLO  # type: ignore
    except ImportError:
        return None

    h, w = aligned_actual.shape[:2]
    model = YOLO(model_path)
    results = model(aligned_actual, conf=conf_threshold, verbose=False)
    regions: List[Dict[str, Any]] = []

    for res in results:
        names = getattr(res, "names", {}) or {}
        if res.boxes is None:
            continue
        for box in res.boxes:
            xyxy = box.xyxy[0].tolist()
            x1, y1, x2, y2 = xyxy
            cls_idx = int(box.cls[0].item())
            conf_val = round(float(box.conf[0].item()), 4)
            class_name = str(names.get(cls_idx, f"defect_class_{cls_idx}"))
            bw = max(1.0, x2 - x1)
            bh = max(1.0, y2 - y1)
            regions.append(
                {
                    "id": f"yolo_{uuid.uuid4().hex[:8]}",
                    "source": "yolo",
                    "bbox": {
                        "x": round(max(0.0, x1 / w), 4),
                        "y": round(max(0.0, y1 / h), 4),
                        "width": round(min(1.0, bw / w), 4),
                        "height": round(min(1.0, bh / h), 4),
                    },
                    "pixelArea": int(bw * bh),
                    "classification": class_name,
                    "confidence": conf_val,
                    "severity": None,
                    "status": "pending",
                    "reviewerNotes": "",
                    "createdBy": os.path.basename(model_path),
                }
            )

    return os.path.basename(model_path), regions


def analyze_pair(
    ref_path: str,
    actual_path: str,
    overlay_out_path: str,
    aligned_actual_out_path: Optional[str] = None,
    sensitivity: int = 32,
    model_path: Optional[str] = None,
) -> Dict[str, Any]:
    if cv2 is None or np is None:
        raise RuntimeError(f"OpenCV (cv2) is not installed in Python environment: {IMPORT_ERROR}")

    ref_img = cv2.imread(ref_path)
    actual_img = cv2.imread(actual_path)
    if ref_img is None or actual_img is None:
        raise ValueError("Unable to decode one or both image files.")

    aligned_actual, alignment_applied = align_images_orb(ref_img, actual_img)
    if aligned_actual_out_path:
        cv2.imwrite(aligned_actual_out_path, aligned_actual)

    diff_pct, diff_regions, overlay = compute_difference_map(
        ref_img, aligned_actual, sensitivity=sensitivity
    )
    cv2.imwrite(overlay_out_path, overlay)

    yolo_path = model_path or os.environ.get("YOLO_MODEL_PATH", "")
    yolo_res = run_yolo_inference(aligned_actual, yolo_path)

    h, w = ref_img.shape[:2]
    if yolo_res is not None:
        model_name, yolo_regions = yolo_res
        return {
            "detectionEngine": "yolo",
            "modelName": model_name,
            "alignmentApplied": alignment_applied,
            "imageWidth": int(w),
            "imageHeight": int(h),
            "differencePercentage": diff_pct,
            "flaggedCount": len(yolo_regions),
            "regions": yolo_regions,
        }

    return {
        "detectionEngine": "opencv_diff",
        "modelName": None,
        "alignmentApplied": alignment_applied,
        "imageWidth": int(w),
        "imageHeight": int(h),
        "differencePercentage": diff_pct,
        "flaggedCount": len(diff_regions),
        "regions": diff_regions,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="DEFECTVISION Python OpenCV/YOLO Analyzer")
    parser.add_argument("--ref", required=True, help="Path to reference/original image")
    parser.add_argument("--actual", required=True, help="Path to actual/defective image")
    parser.add_argument("--overlay", required=True, help="Output path for RGBA diff overlay PNG")
    parser.add_argument("--aligned", required=False, help="Optional output path for aligned actual image")
    parser.add_argument("--sensitivity", type=int, default=32, help="Pixel delta threshold (12-120)")
    parser.add_argument("--model", required=False, default="", help="Optional path to YOLO .pt weights")
    args = parser.parse_args()

    result = analyze_pair(
        ref_path=args.ref,
        actual_path=args.actual,
        overlay_out_path=args.overlay,
        aligned_actual_out_path=args.aligned,
        sensitivity=args.sensitivity,
        model_path=args.model or None,
    )
    print(json.dumps(result))


if __name__ == "__main__":
    main()
