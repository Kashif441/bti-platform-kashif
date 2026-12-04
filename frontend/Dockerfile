# Stage 1 — build the Vite/React app
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependency manifests first for layer caching
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY . .

# VITE_API_URL is baked into the bundle at build time.
# Override with --build-arg VITE_API_URL=http://your-backend:8000/api/v1
ARG VITE_API_URL=http://localhost:8000/api/v1
ENV VITE_API_URL=${VITE_API_URL}

# Quick-access demo login buttons on the sign-in page. Defaults to on for local
# development; pass VITE_SHOW_DEMO_LOGIN=false for any shared deployment so the
# demo credentials are not compiled into the JS bundle at all.
ARG VITE_SHOW_DEMO_LOGIN=true
ENV VITE_SHOW_DEMO_LOGIN=${VITE_SHOW_DEMO_LOGIN}

RUN npm run build

# Stage 2 — serve with Nginx
FROM nginx:1.27-alpine

# Remove default Nginx config
RUN rm /etc/nginx/conf.d/default.conf

COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy built assets from stage 1
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
