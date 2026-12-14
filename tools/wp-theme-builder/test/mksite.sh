#!/bin/bash
# mksite.sh <name> <theme dir> <port>: fresh WordPress (SQLite) with the theme installed and active, served by php -S.
set -e
W=${WP_TEST_DIR:-$(cd "$(dirname "$0")" && pwd)/.wp}
# $W/core: a WordPress checkout; $W/sqlite: the sqlite-database-integration plugin repository.
S=$W/sites/$1
rm -rf $S; mkdir -p $W/sites
cp -r $W/core $S
rm -rf $S/.git
P=$S/wp-content/plugins/sqlite-database-integration
cp -rL $W/sqlite/packages/plugin-sqlite-database-integration $P
sed -e "s#{SQLITE_IMPLEMENTATION_FOLDER_PATH}#$P#" -e "s#{SQLITE_PLUGIN}#sqlite-database-integration/load.php#" $P/db.copy > $S/wp-content/db.php
cat > $S/wp-config.php <<CFG
<?php
define( 'DB_NAME', 'wp' ); define( 'DB_USER', '' ); define( 'DB_PASSWORD', '' ); define( 'DB_HOST', '' );
define( 'DB_CHARSET', 'utf8mb4' ); define( 'DB_COLLATE', '' );
define( 'DB_DIR', __DIR__ . '/wp-content/database/' ); define( 'DB_FILE', '.ht.sqlite' );
define( 'AUTH_KEY', 'k1' ); define( 'SECURE_AUTH_KEY', 'k2' ); define( 'LOGGED_IN_KEY', 'k3' ); define( 'NONCE_KEY', 'k4' );
define( 'AUTH_SALT', 's1' ); define( 'SECURE_AUTH_SALT', 's2' ); define( 'LOGGED_IN_SALT', 's3' ); define( 'NONCE_SALT', 's4' );
define( 'WP_HOME', 'http://127.0.0.1:$3' ); define( 'WP_SITEURL', 'http://127.0.0.1:$3' );
define( 'WP_DEBUG', true ); define( 'WP_DEBUG_LOG', true ); define( 'WP_DEBUG_DISPLAY', false );
define( 'AUTOMATIC_UPDATER_DISABLED', true ); define( 'WP_HTTP_BLOCK_EXTERNAL', true );
\$table_prefix = 'wp_';
if ( ! defined( 'ABSPATH' ) ) { define( 'ABSPATH', __DIR__ . '/' ); }
require_once ABSPATH . 'wp-settings.php';
CFG
cp -r $2 $S/wp-content/themes/
cat > $S/install.php <<'PHPI'
<?php
define( 'WP_INSTALLING', true );
$_SERVER['HTTP_HOST'] = '127.0.0.1';
require __DIR__ . '/wp-load.php';
require ABSPATH . 'wp-admin/includes/upgrade.php';
wp_install( 'Test', 'admin', 'admin@example.com', true, '', 'admin' );
PHPI
(cd $S && php install.php >/dev/null)
echo "installed $S"
