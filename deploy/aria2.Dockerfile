FROM alpine:3.23
RUN apk add --no-cache aria2 ca-certificates
CMD ["sh", "-ec", "case $ARIA2_CONCURRENT in 1|2) ;; *) exit 1;; esac; exec aria2c --enable-rpc --rpc-listen-all --rpc-secret=\"${ARIA2_RPC_SECRET:?required}\" --max-concurrent-downloads=$ARIA2_CONCURRENT --continue=true --dir=/data/downloads/aria2 --auto-file-renaming=false --allow-overwrite=false --all-proxy=''"]
