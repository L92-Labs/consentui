#!/bin/sh
# Official postgres image runs this once, only with an empty data directory.
set -eu
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set ON_ERROR_STOP=1 <<'SQL'
\getenv app_password CONSENTUI_APP_PASSWORD
CREATE ROLE consentui_app LOGIN PASSWORD :'app_password';
GRANT CREATE ON DATABASE consentui TO consentui_app;
SQL
