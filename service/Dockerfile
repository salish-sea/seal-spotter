# Built from the repository root: docker build -f service/Dockerfile .
# MIEWID=1 adds WildMe's model, which gives better suggestions (docs/matching.md). Its authors
# state no licence for it, so it is left out until they have said we may use it.
ARG MIEWID=0

FROM python:3.13-slim AS model-1
WORKDIR /build
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch \
 && pip install --no-cache-dir timm safetensors onnx onnxscript onnxruntime huggingface_hub numpy
COPY tools/export_miewid.py .
RUN mkdir /model && python export_miewid.py /model/miewid.onnx

FROM python:3.13-slim AS model-0
RUN mkdir /model

FROM model-${MIEWID} AS model

FROM python:3.13-slim
WORKDIR /app
COPY service/ service/
RUN pip install --no-cache-dir "./service[miewid]"
COPY --from=model /model /model
ENV DATA_DIR=/data MIEWID_ONNX=/model/miewid.onnx PYTHONUNBUFFERED=1
EXPOSE 8080
CMD ["uvicorn", "sealspotter.app:app", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers", "--forwarded-allow-ips", "*"]
