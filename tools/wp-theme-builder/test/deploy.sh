#!/bin/bash
# deploy.sh <name> <theme dir> <port> <theme slug>: fresh WordPress with the theme, serve it, run the page importer.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
W=${WP_TEST_DIR:-$HERE/.wp}
pkill -f "php -S 127.0.0.1:$3" || true
$HERE/mksite.sh $1 $2 $3 >/dev/null 2>&1
cd $W/sites/$1
cat > activate.php <<'PHPA'
<?php
$_SERVER['HTTP_HOST'] = '127.0.0.1';
require __DIR__ . '/wp-load.php';
switch_theme( $argv[1] );
echo get_stylesheet(), "\n";
PHPA
php activate.php $4
(PHP_CLI_SERVER_WORKERS=4 nohup php -S 127.0.0.1:$3 -t . $HERE/router.php > $W/$1.log 2>&1 &)
sleep 1
cd "$HERE" && node setup.js http://127.0.0.1:$3 fgl-setup
