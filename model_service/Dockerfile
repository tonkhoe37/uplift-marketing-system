FROM python:3.11-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    MODEL_ARTIFACT_DIR=/app/artifacts \
    EVALUATION_REPORT_PATH=/app/artifacts/evaluation_report.json
# Nếu có requirements.lock (pip freeze lúc train) thì dùng để khớp phiên bản scikit-learn với mô hình đã lưu
COPY requirements*.txt requirements.lock* ./
RUN if [ -f requirements.lock ]; then pip install --no-cache-dir -r requirements.lock; \
    else pip install --no-cache-dir -r requirements.txt; fi
COPY uplift ./uplift
COPY app ./app
COPY contracts ./contracts
COPY config.yaml config.synthetic.yaml ./
# artifacts/ được mount từ ngoài vào:  -v ./artifacts:/app/artifacts:ro
EXPOSE 8001
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]
