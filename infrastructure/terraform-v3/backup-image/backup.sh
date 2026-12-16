#!/bin/sh
# pg_dump comprimido directo a S3 en clase Glacier Deep Archive (sin tocar disco).
set -eu
FECHA=$(date -u +%Y-%m-%d)
DESTINO="s3://${BUCKET}/rds/${DB_NAME}-${FECHA}.sql.gz"
echo "Copia de ${DB_NAME} -> ${DESTINO}"
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" --no-owner \
  | gzip -9 \
  | aws s3 cp - "$DESTINO" --storage-class DEEP_ARCHIVE --expected-size 10000000000
echo "Copia terminada"
