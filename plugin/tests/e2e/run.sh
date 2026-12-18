#!/usr/bin/env bash
# End-to-end test of the Shipcove receiver against real WordPress + MySQL/MariaDB.
#
# It installs two WordPress sites from a WordPress core folder (a "Studio"
# source site and a "production" site with the receiver), builds real packages
# with tools/make-package.php, and drives the API with the signed reference
# client (tools/shipcove-client.php). Nothing is mocked.
#
# Requirements: PHP 7.4+ CLI with mysqli, zip, sodium, curl; a MySQL or MariaDB
# server; mysqldump or mariadb-dump; two empty databases the DB user owns.
#
# Usage:
#   WP_CORE_DIR=/path/to/wordpress DB_USER=wp DB_PASS=wp \
#   DB_PROD=shipcove_prod DB_SRC=shipcove_src plugin/tests/e2e/run.sh
#
# Optional: DB_HOST (127.0.0.1), WORK_DIR (/tmp/shipcove-e2e), PORT_PROD (8880),
# PORT_SRC (8881), E2E_BIG_ROWS (150000, rows in the multi-slice/crash test),
# KEEP=1 to leave the sites and servers running afterwards.
#
# WARNING: both databases are emptied.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_ROOT="$(cd "$HERE/../.." && pwd)"
: "${WP_CORE_DIR:?Set WP_CORE_DIR to a WordPress core folder}"
DB_HOST="${DB_HOST:-127.0.0.1}"
: "${DB_USER:?}" "${DB_PASS:?}" "${DB_PROD:?}" "${DB_SRC:?}"
WORK_DIR="${WORK_DIR:-/tmp/shipcove-e2e}"
PORT_PROD="${PORT_PROD:-8880}"
PORT_SRC="${PORT_SRC:-8881}"
PROD_URL="http://localhost:$PORT_PROD"
SRC_URL="http://localhost:$PORT_SRC"
DUMP_BIN="$(command -v mariadb-dump || command -v mysqldump)"
MYSQL_BIN="$(command -v mariadb || command -v mysql)"

mysql_q() { "$MYSQL_BIN" -h"$DB_HOST" -u"$DB_USER" -p"$DB_PASS" -N "$@"; }

PIDS=()
start_server() { # dir port logfile
	PHP_CLI_SERVER_WORKERS=4 php -c "$WORK_DIR/php.ini" -S "localhost:$2" -t "$1" "$HERE/lib/router.php" >"$3" 2>&1 &
	echo $!
}
stop_servers() {
	if [ "${KEEP:-0}" != "1" ]; then
		for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done
		pkill -f "php -c $WORK_DIR/php.ini -S" 2>/dev/null || true
	fi
}
trap stop_servers EXIT

echo "== Preparing $WORK_DIR"
case "$WORK_DIR" in /tmp/*|/home/*|/var/tmp/*) ;; *) echo "WORK_DIR must be under /tmp, /home or /var/tmp"; exit 2;; esac
rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR/pkgs" "$WORK_DIR/prod-private"
cat > "$WORK_DIR/php.ini" <<EOF
post_max_size=8M
upload_max_filesize=2M
max_execution_time=30
memory_limit=256M
EOF

for t in prod src; do
	cp -r "$WP_CORE_DIR" "$WORK_DIR/$t"
	rm -rf "$WORK_DIR/$t/.git" "$WORK_DIR/$t/wp-config.php"
done

write_config() { # dir db prefix extra
	{
		echo "<?php"
		echo "define('DB_NAME','$2'); define('DB_USER','$DB_USER'); define('DB_PASSWORD','$DB_PASS'); define('DB_HOST','$DB_HOST');"
		echo "define('DB_CHARSET','utf8mb4'); define('DB_COLLATE','');"
		for k in AUTH_KEY SECURE_AUTH_KEY LOGGED_IN_KEY NONCE_KEY AUTH_SALT SECURE_AUTH_SALT LOGGED_IN_SALT NONCE_SALT; do
			echo "define('$k','$(php -r 'echo bin2hex(random_bytes(32));')');"
		done
		echo "\$table_prefix = '$3';"
		echo "$4"
		echo "define('WP_HTTP_BLOCK_EXTERNAL', true);"
		echo "define('WP_DEBUG', true); define('WP_DEBUG_LOG', true); define('WP_DEBUG_DISPLAY', false);"
		echo "if ( ! defined( 'ABSPATH' ) ) define( 'ABSPATH', __DIR__ . '/' );"
		echo "require_once ABSPATH . 'wp-settings.php';"
	} > "$1/wp-config.php"
}
# Production uses a different table prefix than the source, like a real host.
write_config "$WORK_DIR/prod" "$DB_PROD" "prd_" "define('SHIPCOVE_ALLOW_INSECURE', true); /*E2E_INSECURE*/
define('SHIPCOVE_DATA_DIR', '$WORK_DIR/prod-private/shipcove');
define('SHIPCOVE_STEP_SECONDS', 5);"
write_config "$WORK_DIR/src" "$DB_SRC" "wp_" ""

echo "== Emptying databases $DB_PROD and $DB_SRC"
for db in "$DB_PROD" "$DB_SRC"; do
	tables=$(mysql_q -e "SELECT GROUP_CONCAT(CONCAT('\`',table_name,'\`')) FROM information_schema.tables WHERE table_schema='$db'")
	if [ "$tables" != "NULL" ] && [ -n "$tables" ]; then mysql_q "$db" -e "SET FOREIGN_KEY_CHECKS=0; DROP TABLE $tables"; fi
done

echo "== Installing WordPress"
php "$HERE/lib/install.php" "$WORK_DIR/prod" "$PROD_URL" "Production Site"
php "$HERE/lib/install.php" "$WORK_DIR/src" "$SRC_URL" "Studio Source Site"

echo "== Source content"
S="$WORK_DIR/src/wp-content"
mkdir -p "$S/themes/studio-theme" "$S/plugins/studio-helper" "$S/plugins/sqlite-database-integration" "$S/uploads/2026/12" "$S/database"
printf '/*\nTheme Name: Studio Theme\nVersion: 1.0\n*/\nbody { background: url(%s/wp-content/uploads/2026/12/bg.png); }\n' "$SRC_URL" > "$S/themes/studio-theme/style.css"
cat > "$S/themes/studio-theme/index.php" <<'EOF'
<?php get_header(); ?><main><?php while ( have_posts() ) { the_post(); the_title( '<h1>', '</h1>' ); the_content(); } ?></main><p id="studio-theme-marker">STUDIO-THEME</p><?php get_footer();
EOF
printf '<?php\n/*\nPlugin Name: Studio Helper\nVersion: 1.0\n*/\nadd_action( "wp_footer", function () { echo "<p>STUDIO-HELPER</p>"; } );\n' > "$S/plugins/studio-helper/studio-helper.php"
printf '<?php\n/*\nPlugin Name: SQLite Database Integration\nVersion: 2.0\n*/\n' > "$S/plugins/sqlite-database-integration/load.php"
printf '<?php // SQLite drop-in (must not be deployed)\n' > "$S/db.php"
printf 'SQLite format 3' > "$S/database/.ht.sqlite"
printf 'photo' > "$S/uploads/2026/12/photo.jpg"
printf 'png' > "$S/uploads/2026/12/bg.png"
printf '<?php echo "should never be deployed";\n' > "$S/uploads/2026/12/shell.php"
head -c 3000000 /dev/urandom > "$S/uploads/2026/12/big-video.bin"
php "$HERE/lib/wpeval.php" "$WORK_DIR/src" "$HERE/lib/seed-source.php"

echo "== Starting web servers"
PIDS+=("$(start_server "$WORK_DIR/prod" "$PORT_PROD" "$WORK_DIR/prod-server.log")")
PIDS+=("$(start_server "$WORK_DIR/src" "$PORT_SRC" "$WORK_DIR/src-server.log")")
sleep 1

echo "== Installing the receiver on production"
cp -r "$PLUGIN_ROOT/shipcove-receiver" "$WORK_DIR/prod/wp-content/plugins/"
php "$HERE/lib/wpeval.php" "$WORK_DIR/prod" '
$r = activate_plugin( "shipcove-receiver/shipcove-receiver.php" );
if ( is_wp_error( $r ) ) { echo $r->get_error_message(); exit( 1 ); }
list( $id, $secret ) = Shipcove_Keys::create( "e2e" );
file_put_contents( getenv( "WORK_DIR" ) . "/conn.txt", Shipcove_Keys::connection_string( home_url(), $id, $secret ) );
wp_insert_post( array( "post_title" => "PROD ONLY POST", "post_status" => "publish" ) );
echo "receiver active\n";'
export WORK_DIR

echo "== Building packages"
"$DUMP_BIN" -h"$DB_HOST" -u"$DB_USER" -p"$DB_PASS" --single-transaction --default-character-set=utf8mb4 "$DB_SRC" > "$WORK_DIR/pkgs/src.sql"
php "$PLUGIN_ROOT/tools/make-package.php" --wp-dir="$WORK_DIR/src" --sql="$WORK_DIR/pkgs/src.sql" \
	--source-url="$SRC_URL" --out="$WORK_DIR/pkgs/main.zip" --dirs=themes,plugins,uploads \
	--add="wp-content/db.php=$S/db.php" --add="wp-content/database/.ht.sqlite=$S/database/.ht.sqlite" >/dev/null

echo "== Permission check regression test (inside WordPress)"
status=0
php "$HERE/lib/wpeval.php" "$WORK_DIR/prod" "$PLUGIN_ROOT/tests/wp/auth-check-twice.php" || status=1

echo "== Running API tests"
export SHIPCOVE_CONN="$(cat "$WORK_DIR/conn.txt")"
export E2E_WORK_DIR="$WORK_DIR" E2E_PROD_DIR="$WORK_DIR/prod" E2E_SRC_DIR="$WORK_DIR/src" E2E_PLUGIN_ROOT="$PLUGIN_ROOT"
export E2E_DB_HOST="$DB_HOST" E2E_DB_USER="$DB_USER" E2E_DB_PASS="$DB_PASS" E2E_DB_PROD="$DB_PROD" E2E_DB_SRC="$DB_SRC"
export E2E_PROD_URL="$PROD_URL" E2E_SRC_URL="$SRC_URL" E2E_DUMP_BIN="$DUMP_BIN"
php "$HERE/e2e.php" || status=1

echo "== Crash and resume test"
php "$HERE/lib/wpeval.php" "$WORK_DIR/src" "$HERE/lib/big-table.php"
"$DUMP_BIN" -h"$DB_HOST" -u"$DB_USER" -p"$DB_PASS" --single-transaction --default-character-set=utf8mb4 "$DB_SRC" > "$WORK_DIR/pkgs/big.sql"
php "$PLUGIN_ROOT/tools/make-package.php" --wp-dir="$WORK_DIR/src" --sql="$WORK_DIR/pkgs/big.sql" \
	--source-url="$SRC_URL" --out="$WORK_DIR/pkgs/big.zip" --dirs=themes,plugins,uploads >/dev/null
CLIENT="php $PLUGIN_ROOT/tools/shipcove-client.php"
id=$($CLIENT upload "$WORK_DIR/pkgs/big.zip" --quiet | php -r 'echo json_decode(stream_get_contents(STDIN), true)["id"];')
echo "uploaded $id"
# Start applying, then kill the production web server in the middle of a slice.
$CLIENT apply "$id" --quiet > "$WORK_DIR/crash-apply.json" 2>&1 &
apply_pid=$!
for i in $(seq 1 60); do
	step=$(mysql_q "$DB_PROD" -e "SELECT step FROM prd_shipcove_jobs WHERE id='$id'")
	[ "$step" = "db_import" ] && break
	sleep 0.5
done
sleep 2
pkill -9 -f "php -c $WORK_DIR/php.ini -S localhost:$PORT_PROD" || true
wait "$apply_pid" 2>/dev/null || true
echo "killed the production server during step: $(mysql_q "$DB_PROD" -e "SELECT step FROM prd_shipcove_jobs WHERE id='$id'")"
PIDS+=("$(start_server "$WORK_DIR/prod" "$PORT_PROD" "$WORK_DIR/prod-server2.log")")
sleep 1
result=$($CLIENT apply "$id" --quiet || true)
echo "$result"
crash_ok=1
echo "$result" | grep -q '"status":"completed"' || crash_ok=0
crash_seen=$(mysql_q "$DB_PROD" -e "SELECT COUNT(*) FROM prd_shipcove_log WHERE job_id='$id' AND message LIKE '%stopped unexpectedly%'")
if [ "$crash_seen" = "0" ]; then echo "note: no interrupted slice was detected (the kill landed between slices)"; else echo "the receiver detected the interrupted slice and resumed"; fi
src_rows=$(mysql_q "$DB_SRC" -e "SELECT COUNT(*), COUNT(DISTINCT id) FROM wp_big")
prod_rows=$(mysql_q "$DB_PROD" -e "SELECT COUNT(*), COUNT(DISTINCT id) FROM prd_big")
left=$(mysql_q "$DB_PROD" -e "SELECT COUNT(*) FROM prd_big WHERE url LIKE '%localhost:$PORT_SRC%' OR payload LIKE '%localhost:$PORT_SRC%'")
slices=$(mysql_q "$DB_PROD" -e "SELECT COUNT(*) FROM prd_shipcove_log WHERE job_id='$id' AND message LIKE 'Step % finished.'")
echo "source rows: $src_rows / production rows: $prod_rows / unreplaced: $left"
[ "$src_rows" = "$prod_rows" ] || crash_ok=0
[ "$left" = "0" ] || crash_ok=0
page=$(curl -fsS "$PROD_URL/hello-from-studio/" || true)
case "$page" in *STUDIO-THEME*) ;; *) echo "post page does not show the Studio theme"; crash_ok=0;; esac
if [ "$crash_ok" = "1" ]; then echo "PASS crash and resume"; else echo "FAIL crash and resume"; status=1; fi

if grep -q "PHP Fatal\|PHP Warning" "$WORK_DIR/prod/wp-content/debug.log" 2>/dev/null; then
	echo "== PHP errors in production debug.log:"; grep "PHP Fatal\|PHP Warning" "$WORK_DIR/prod/wp-content/debug.log" | head -20
	status=1
fi
exit $status
