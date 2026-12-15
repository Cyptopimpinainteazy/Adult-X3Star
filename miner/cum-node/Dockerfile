# Cum Node miner (adult worker image). Build from the REPO ROOT:
#   docker build -f miner/cum-node/Dockerfile -t x3star/cum-node .
# Run with GPU:
#   docker run --gpus all --env-file miner/cum-node/.env --tmpfs /var/lib/cum-node/work/jobs:rw,size=4g,mode=0700 x3star/cum-node run
FROM nvidia/cuda:12.1.1-cudnn8-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --uid 10001 cumnode
WORKDIR /opt/x3star

# voice_service (in-process voice runners) + the ComfyUI workflow the keyframe runner builds from
COPY services/voice /opt/x3star/services/voice
COPY docs/architecture/comfyui /opt/x3star/docs/architecture/comfyui
COPY miner/cum-node /opt/x3star/miner/cum-node

RUN python3 -m pip install --upgrade pip \
    && python3 -m pip install /opt/x3star/miner/cum-node \
    && python3 -m pip install -r /opt/x3star/services/voice/requirements.txt
# GPU engines (optional, large): XTTS-v2 + torch. Check model licences before commercial use.
ARG WITH_XTTS=0
RUN if [ "$WITH_XTTS" = "1" ]; then python3 -m pip install "/opt/x3star/services/voice[xtts]"; fi

ENV CUM_NODE_KEY_PATH=/var/lib/cum-node/node_ed25519.pem \
    CUM_NODE_WORK_DIR=/var/lib/cum-node/work \
    CUM_NODE_WORKFLOW_PATH=/opt/x3star/docs/architecture/comfyui/x3star-realtime-morph.workflow.json \
    CUM_NODE_VOICE_SERVICE_PATH=/opt/x3star/services/voice \
    CUM_NODE_ADULT_OPT_IN=0

RUN mkdir -p /var/lib/cum-node/work/jobs && chown -R cumnode:cumnode /var/lib/cum-node && chmod 700 /var/lib/cum-node
VOLUME ["/var/lib/cum-node"]
USER cumnode
ENTRYPOINT ["cum-node"]
CMD ["run"]
