FROM node:22-alpine

LABEL org.opencontainers.image.source="https://github.com/Musxi/band-feed-agent" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.title="Band Feed Agent" \
      org.opencontainers.image.description="Content agent for Band Feed signals, local RSS, and JSON Feeds."

WORKDIR /app

COPY LICENSE package.json agent-runner.mjs ./
COPY agent.config.example.json ./agent.config.json
COPY lib ./lib

RUN mkdir -p /app/data /app/output && chown node:node /app/data /app/output

ENV NODE_ENV=production \
    AGENT_CONFIG_PATH=/app/agent.config.json \
    STATE_FILE=/app/data/state.json \
    OUTPUT_DIR=/app/output \
    POLL_INTERVAL_SECONDS=300

USER node

CMD ["node", "agent-runner.mjs"]
