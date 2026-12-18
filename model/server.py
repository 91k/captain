"""Open-weights d1 behind the hosted Liquid API's own protocol.

POST /decisions/v1/systemone takes the hosted request ({model, state, images,
questions}) and returns the hosted response ({answers, usage}), so morioh's one
client reaches either: point MORIOH_LIQUID_BASE_URL here and set
MORIOH_LIQUID_MODEL to the open model's id. Runs on the Mac host (mps, bf16).

Limits:
  - one model per process (D1_MODEL); the request's model field is not used
  - one forward pass at a time (a lock); concurrent calls queue
  - no authentication: bind it to loopback or a trusted network
"""
import base64
import io
import os
import threading
import time
from typing import Any, Dict, List, Optional

import torch
from fastapi import FastAPI
from PIL import Image
from pydantic import BaseModel

MODEL_ID = os.environ.get('D1_MODEL', 'LiquidAI/d1-2B')
DEVICE = 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
DTYPE = torch.float32 if DEVICE == 'cpu' else torch.bfloat16

app = FastAPI(title='morioh d1 server')
model = None
lock = threading.Lock()


def load():
    global model
    if model is None:
        from transformers import AutoModel

        model = AutoModel.from_pretrained(MODEL_ID, trust_remote_code=True, dtype=DTYPE).to(DEVICE)
        model.eval()
    return model


class SystemOneRequest(BaseModel):
    model: Optional[str] = None
    state: Any = None
    images: List[str] = []
    questions: Dict[str, Dict[str, Any]]


def decode(data_url: str) -> Image.Image:
    # data:image/png;base64,....; a bare base64 string is accepted too
    payload = data_url.split(',', 1)[1] if data_url.startswith('data:') else data_url
    return Image.open(io.BytesIO(base64.b64decode(payload))).convert('RGB')


@app.get('/health')
def health():
    return {'model': MODEL_ID, 'device': DEVICE, 'dtype': str(DTYPE), 'loaded': model is not None}


@app.post('/decisions/v1/systemone')
def system_one(req: SystemOneRequest):
    media = [decode(i) for i in req.images] or None
    with lock:
        m = load()
        started = time.time()
        with torch.inference_mode():
            out = m.system_one(req.state, req.questions, media=media)
    usage = dict(out.get('usage') or {})
    usage['latency_ms'] = int((time.time() - started) * 1000)
    return {'answers': out['answers'], 'usage': usage}
