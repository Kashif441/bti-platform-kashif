FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

RUN pip install shap --default-timeout=1000

COPY . .

EXPOSE 8000
