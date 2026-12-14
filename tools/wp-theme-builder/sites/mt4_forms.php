<?php
/**
 * Sends the contact, quote and subscribe forms by email.
 *
 * The forms keep the HTML site's markup, and main.js keeps checking the fields and showing the thank-you and error
 * messages. On the HTML site main.js posts the fields to /api/send/; on WordPress it posts them to the REST route
 * below (functions.php gives main.js its address), which answers in the same way and checks the same rules.
 * Messages go to the site admin email with wp_mail(); change it with the "fgl_form_recipient" filter.
 *
 * @package x
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action( 'rest_api_init', function () {
	register_rest_route( 'mt4greylabel/v1', '/send', array(
		'methods'             => 'POST',
		'callback'            => 'fgl_send_form',
		'permission_callback' => '__return_true',
	) );
} );

/**
 * The forms and their fields, as on the HTML site (api/send.js).
 */
function fgl_forms() {
	return array(
		'contact-form'   => array( 'subject' => 'New contact message', 'fields' => array( 'name', 'email', 'phone', 'country', 'company', 'message' ), 'required' => array( 'name', 'email', 'country', 'message', 'consent' ) ),
		'quote-form'     => array( 'subject' => 'New quote request', 'fields' => array( 'name', 'email', 'phone', 'country', 'company', 'service', 'budget', 'message' ), 'required' => array( 'name', 'email', 'country', 'service', 'message', 'consent' ) ),
		'subscribe-form' => array( 'subject' => 'New guide subscriber', 'fields' => array( 'email' ), 'required' => array( 'email' ) ),
	);
}

/**
 * Check the fields. Returns array( errors, clean values ).
 *
 * @param array $spec Form.
 * @param array $body Posted fields.
 */
function fgl_check_form( $spec, $body ) {
	$services = array( 'MT4 Grey Label', 'MT5 Grey Label', 'MT4 White Label', 'MT5 White Label', 'Admin License', 'Turnkey Brokerage', 'Forex CRM', 'Liquidity', 'Trading Platforms', 'Company and License', 'Branding and Marketing', 'Not sure yet' );
	$budgets  = array( 'Prefer to discuss', 'Lean setup', 'Full stack', 'Admin or multi-brand' );
	$max      = array( 'name' => 100, 'email' => 254, 'phone' => 40, 'country' => 80, 'company' => 120, 'service' => 80, 'budget' => 60, 'message' => 4000 );
	$errors   = array();
	$clean    = array();
	foreach ( $spec['fields'] as $f ) {
		$v = isset( $body[ $f ] ) && is_string( $body[ $f ] ) ? trim( $body[ $f ] ) : '';
		if ( 'message' !== $f ) {
			$v = trim( preg_replace( '/[\r\n]+/', ' ', $v ) );
		}
		if ( mb_strlen( $v ) > $max[ $f ] ) {
			$errors[ $f ] = 'This is too long.';
			continue;
		}
		$clean[ $f ] = $v;
		if ( in_array( $f, $spec['required'], true ) && '' === $v ) {
			$errors[ $f ] = 'This field is required.';
			continue;
		}
		if ( '' === $v ) {
			continue;
		}
		if ( 'email' === $f && ! is_email( $v ) ) {
			$errors[ $f ] = 'Enter a valid email address.';
		} elseif ( 'phone' === $f && ! preg_match( '/^[+\d][\d\s().-]{5,39}$/', $v ) ) {
			$errors[ $f ] = 'Enter a valid phone number.';
		} elseif ( 'service' === $f && ! in_array( $v, $services, true ) ) {
			$errors[ $f ] = 'Choose a service from the list.';
		} elseif ( 'budget' === $f && ! in_array( $v, $budgets, true ) ) {
			$errors[ $f ] = 'Choose a budget from the list.';
		} elseif ( 'message' === $f && mb_strlen( $v ) < 10 ) {
			$errors[ $f ] = 'Please write at least 10 characters.';
		}
	}
	if ( in_array( 'consent', $spec['required'], true ) ) {
		$c = isset( $body['consent'] ) ? $body['consent'] : '';
		if ( ! ( true === $c || 'on' === $c || 'true' === $c ) ) {
			$errors['consent'] = 'Please accept the privacy policy.';
		}
	}
	return array( $errors, $clean );
}

/**
 * REST callback: same answers as the HTML site's /api/send/.
 *
 * @param WP_REST_Request $request Request.
 */
function fgl_send_form( $request ) {
	$body  = $request->get_json_params();
	$forms = fgl_forms();
	if ( ! is_array( $body ) ) {
		return new WP_REST_Response( array( 'ok' => false, 'error' => 'bad_request' ), 400 );
	}
	$form = isset( $body['form'] ) && is_string( $body['form'] ) ? $body['form'] : '';
	if ( ! isset( $forms[ $form ] ) ) {
		return new WP_REST_Response( array( 'ok' => false, 'error' => 'unknown_form' ), 400 );
	}
	// Honeypot: real visitors never fill this field. Pretend success so bots learn nothing.
	if ( ! empty( $body['website'] ) ) {
		return new WP_REST_Response( array( 'ok' => true ), 200 );
	}
	// At most 6 messages per visitor in 10 minutes.
	$key  = 'fgl_form_' . md5( isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : 'unknown' );
	$hits = (int) get_transient( $key );
	if ( $hits >= 6 ) {
		return new WP_REST_Response( array( 'ok' => false, 'error' => 'too_many_requests' ), 429 );
	}
	set_transient( $key, $hits + 1, 10 * MINUTE_IN_SECONDS );

	$spec               = $forms[ $form ];
	list( $errors, $clean ) = fgl_check_form( $spec, $body );
	if ( $errors ) {
		return new WP_REST_Response( array( 'ok' => false, 'errors' => $errors ), 400 );
	}

	$labels = array( 'name' => 'Name', 'email' => 'Email', 'phone' => 'Phone', 'country' => 'Country', 'company' => 'Company', 'service' => 'Service', 'budget' => 'Budget', 'message' => 'Message' );
	$lines  = array();
	foreach ( $spec['fields'] as $f ) {
		if ( '' !== $clean[ $f ] ) {
			$lines[] = $labels[ $f ] . ': ' . $clean[ $f ];
		}
	}
	$lines[] = '';
	$lines[] = 'Sent from the ' . $form . ' on ' . wp_parse_url( home_url(), PHP_URL_HOST );
	$who     = ! empty( $clean['name'] ) ? $clean['name'] : $clean['email'];
	$to      = apply_filters( 'fgl_form_recipient', get_option( 'admin_email' ), $form );
	$subject = sprintf( '[%s] %s — %s', wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ), $spec['subject'], mb_substr( $who, 0, 80 ) );
	$headers = is_email( $clean['email'] ) ? array( 'Reply-To: ' . $clean['email'] ) : array();

	if ( wp_mail( $to, $subject, implode( "\n", $lines ), $headers ) ) {
		return new WP_REST_Response( array( 'ok' => true ), 200 );
	}
	return new WP_REST_Response( array( 'ok' => false, 'error' => 'send_failed' ), 502 );
}
