FROM python:3.11-slim

WORKDIR /app

# Thư viện hệ thống tối thiểu cho OpenCV & PaddlePaddle trên Linux
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 libgomp1 libglib2.0-0 libsm6 libxext6 libxrender1 libxcb1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
# Dùng opencv-python-headless trên Linux server và kiểm tra nạp sạch cv2 + onnxruntime + paddleocr
RUN sed -i 's/^opencv-python.*/opencv-python-headless>=4.10.0/' requirements.txt \
    && pip install --no-cache-dir -r requirements.txt \
    && python -c "import cv2, onnxruntime, paddleocr; print('AI_DEPS_OK')"

COPY app.py train.py ./
COPY meter_ocr ./meter_ocr
COPY models ./models
COPY dataset/chatbot_intents.json ./dataset/chatbot_intents.json

ENV FLAGS_use_mkldnn=0 \
    FLAGS_enable_mkldnn=0 \
    PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True \
    OMP_NUM_THREADS=2 \
    METER_OCR_WORKERS=2

# Đồng bộ mô hình Chatbot NLP với đúng phiên bản scikit-learn trong container (~1-2 giây)
RUN python train.py

# Tải sẵn trọng số PaddleOCR TextRecognition lúc build để container khởi động nhanh
RUN python -c "from paddleocr import TextRecognition; TextRecognition(device='cpu', enable_mkldnn=False)" || true

EXPOSE 8000

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
