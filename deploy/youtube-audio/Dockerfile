FROM node:22-bookworm
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
COPY deploy/youtube-audio/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/audio && /opt/audio/bin/pip install --no-cache-dir -r /tmp/requirements.txt
COPY package*.json ./
RUN npm ci --omit=dev
COPY db.js ./
COPY services ./services
COPY utils ./utils
COPY scripts/youtube-audio-worker.cjs ./scripts/youtube-audio-worker.cjs
COPY scripts/youtube-audio-remote-worker.cjs ./scripts/youtube-audio-remote-worker.cjs
COPY deploy/youtube-audio/processor.py ./deploy/youtube-audio/processor.py
ENV YOUTUBE_AUDIO_PYTHON=/opt/audio/bin/python YOUTUBE_AUDIO_STORAGE=/app/data/youtube-audio
CMD ["node","scripts/youtube-audio-worker.cjs"]
