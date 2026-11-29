# ---------- Bước 1: build bản tĩnh
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Biến VITE_* được gắn vào code LÚC BUILD, nên phải truyền bằng build arg (mục D2).
# Đây là địa chỉ mà TRÌNH DUYỆT gọi Backend, nên để http://localhost:8080 (không dùng http://backend:8080).
ARG VITE_API_BASE_URL=http://localhost:8080
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_USE_MOCK=false

RUN npm run build && rm -f dist/mockServiceWorker.js

# ---------- Bước 2: phục vụ bằng nginx ở cổng 5173 (mục A7)
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 5173
CMD ["nginx", "-g", "daemon off;"]
