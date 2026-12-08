"""
Optional FastAPI HTTP server for the Python OpenCV + YOLO vision service.
Run with: uvicorn vision_service.server:app --host 0.0.0.0 --port 8001
"""

import os
import tempfile
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from analyzer import analyze_pair

app = FastAPI(title="DEFECTVISION Python Vision Service")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/analyze")
async def analyze_endpoint(
    originalImage: UploadFile = File(...),
    actualImage: UploadFile = File(...),
    sensitivity: int = Form(32),
):
    with tempfile.TemporaryDirectory() as tmpdir:
        ref_path = os.path.join(tmpdir, "ref_input")
        act_path = os.path.join(tmpdir, "act_input")
        overlay_path = os.path.join(tmpdir, "overlay.png")

        with open(ref_path, "wb") as f:
            f.write(await originalImage.read())
        with open(act_path, "wb") as f:
            f.write(await actualImage.read())

        try:
            result = analyze_pair(
                ref_path=ref_path,
                actual_path=act_path,
                overlay_out_path=overlay_path,
                sensitivity=sensitivity,
            )
            import base64

            with open(overlay_path, "rb") as f:
                result["diffOverlayBase64"] = base64.b64encode(f.read()).decode("utf-8")
            return JSONResponse(content=result)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc))
