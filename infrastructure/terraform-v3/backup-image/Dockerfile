FROM postgres:16-alpine
RUN apk add --no-cache aws-cli
COPY backup.sh /backup.sh
RUN chmod +x /backup.sh
USER postgres
ENTRYPOINT ["/backup.sh"]
