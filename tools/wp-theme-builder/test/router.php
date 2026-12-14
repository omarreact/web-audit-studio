<?php
$path = parse_url( $_SERVER['REQUEST_URI'], PHP_URL_PATH );
$file = $_SERVER['DOCUMENT_ROOT'] . $path;
if ( $path !== '/' && file_exists( $file ) && ! is_dir( $file ) ) {
	if ( substr( $file, -4 ) === '.php' ) { chdir( dirname( $file ) ); require $file; return true; }
	return false;
}
if ( is_dir( $file ) && file_exists( rtrim( $file, '/' ) . '/index.php' ) && $path !== '/' ) { chdir( $file ); require rtrim( $file, '/' ) . '/index.php'; return true; }
chdir( $_SERVER['DOCUMENT_ROOT'] );
require 'index.php';
