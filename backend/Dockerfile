FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .

# Install the large ML packages first as a separate cached layer
RUN pip install --no-cache-dir --default-timeout=300 \
    tensorflow-cpu==2.17.0 \
    xgboost==2.1.1 \
    scikit-learn==1.6.1 \
    numpy==1.26.4 \
    pandas==2.2.3

# Install remaining packages (fast, uses cached tensorflow layer above)
RUN pip install --no-cache-dir --default-timeout=300 -r requirements.txt

RUN pip install shap --default-timeout=1000

COPY . .

EXPOSE 8000
