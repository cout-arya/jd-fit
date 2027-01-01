FROM node:20-alpine AS build

WORKDIR /app
COPY package*.json ./
# Clean install including devDependencies (needed for Vite build)
RUN npm ci

COPY . .

# Accept build-time env vars from docker-compose build args
ARG VITE_API_URL=http://localhost:5000
ARG VITE_GOOGLE_CLIENT_ID=

# Expose them to Vite at build time
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID

RUN npm run build

# ── Production stage: Nginx to serve the SPA ──────────────────────────────────
FROM nginx:alpine

# Copy Vite build output
COPY --from=build /app/dist /usr/share/nginx/html

# SPA fallback: all routes serve index.html
RUN printf 'server {\n\
    listen 80;\n\
    root /usr/share/nginx/html;\n\
    index index.html;\n\
    gzip on;\n\
    gzip_types text/css application/javascript application/json image/svg+xml;\n\
    # Required for the Google Identity Services popup to postMessage back.\n\
    add_header Cross-Origin-Opener-Policy "same-origin-allow-popups" always;\n\
    location / {\n\
        try_files $uri $uri/ /index.html;\n\
    }\n\
    # Files in assets/ have a hash in their name, so they never change\n\
    location /assets/ {\n\
        add_header Cache-Control "public, max-age=31536000, immutable";\n\
    }\n\
}\n' > /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
