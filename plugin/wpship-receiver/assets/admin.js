/*
 * WPShip Receiver: Settings › WPShip. Copy buttons, the create, revoke and
 * new-key dialogs, and showing the new secret. No dependencies.
 */
( function () {
	'use strict';

	var root = document.querySelector( '.wpship-admin' );
	if ( ! root ) {
		return;
	}
	root.classList.add( 'wpship-js' );
	var i18n = window.wpshipAdmin || {};
	var live = root.querySelector( '[data-wpship-live]' );

	function announce( text ) {
		if ( ! live ) {
			return;
		}
		live.textContent = '';
		window.setTimeout( function () {
			live.textContent = text;
		}, 50 );
	}

	// Copy -----------------------------------------------------------------

	function fallbackCopy( text ) {
		var ta = document.createElement( 'textarea' );
		ta.value = text;
		ta.setAttribute( 'readonly', '' );
		ta.style.position = 'fixed';
		ta.style.top = '-1000px';
		document.body.appendChild( ta );
		ta.select();
		var ok = false;
		try {
			ok = document.execCommand( 'copy' );
		} catch ( e ) {
			ok = false;
		}
		document.body.removeChild( ta );
		return ok;
	}

	function copyText( text ) {
		if ( navigator.clipboard && window.isSecureContext ) {
			return navigator.clipboard.writeText( text ).then(
				function () {
					return true;
				},
				function () {
					return fallbackCopy( text );
				}
			);
		}
		return Promise.resolve( fallbackCopy( text ) );
	}

	function flashCopied( btn, ok ) {
		var label = btn.getAttribute( 'aria-label' );
		var title = btn.getAttribute( 'title' );
		var hasText = ! label;
		var textNode = null;
		if ( hasText ) {
			// A button with words: swap the last text node for a moment.
			for ( var i = btn.childNodes.length - 1; i >= 0; i-- ) {
				if ( 3 === btn.childNodes[ i ].nodeType && btn.childNodes[ i ].textContent.trim() ) {
					textNode = btn.childNodes[ i ];
					break;
				}
			}
		}
		var before = textNode ? textNode.textContent : null;
		if ( ok ) {
			btn.classList.add( 'wpship-copied' );
			if ( textNode ) {
				textNode.textContent = i18n.copied || 'Copied';
			} else {
				btn.setAttribute( 'title', i18n.copied || 'Copied' );
			}
			announce( i18n.copied || 'Copied' );
		} else {
			announce( i18n.copyFailed || 'Could not copy.' );
		}
		window.setTimeout( function () {
			btn.classList.remove( 'wpship-copied' );
			if ( textNode ) {
				textNode.textContent = before;
			} else if ( null !== title ) {
				btn.setAttribute( 'title', title );
			}
		}, 1600 );
	}

	root.addEventListener( 'click', function ( ev ) {
		var btn = ev.target.closest( '[data-wpship-copy]' );
		if ( ! btn || ! root.contains( btn ) ) {
			return;
		}
		ev.preventDefault();
		copyText( btn.getAttribute( 'data-wpship-copy' ) ).then( function ( ok ) {
			flashCopied( btn, ok );
		} );
	} );

	// Clicking the connection string selects all of it.
	root.querySelectorAll( '[data-wpship-select]' ).forEach( function ( el ) {
		el.addEventListener( 'focus', function () {
			el.select();
		} );
		el.addEventListener( 'click', function () {
			el.select();
		} );
	} );

	// Dialogs --------------------------------------------------------------

	var openModal = null;
	var opener = null;

	function focusables( box ) {
		return Array.prototype.filter.call(
			box.querySelectorAll( 'a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])' ),
			function ( el ) {
				return ! el.disabled && el.offsetParent !== null && 'true' !== el.getAttribute( 'aria-disabled' );
			}
		);
	}

	function show( modal, from, focusEl ) {
		opener = from || document.activeElement;
		modal.hidden = false;
		modal.classList.add( 'is-open' );
		document.body.classList.add( 'wpship-modal-open' );
		openModal = modal;
		var box = modal.querySelector( '.wpship-modal__box' );
		var target = focusEl || focusables( box )[ 0 ] || box;
		window.setTimeout( function () {
			target.focus();
		}, 0 );
	}

	function hide( modal ) {
		modal.hidden = true;
		modal.classList.remove( 'is-open' );
		document.body.classList.remove( 'wpship-modal-open' );
		openModal = null;
		if ( opener && opener.focus ) {
			opener.focus();
		}
		opener = null;
	}

	document.addEventListener( 'keydown', function ( ev ) {
		if ( ! openModal ) {
			return;
		}
		if ( 'Escape' === ev.key ) {
			if ( ! openModal.hasAttribute( 'data-wpship-locked' ) ) {
				ev.preventDefault();
				hide( openModal );
			}
			return;
		}
		if ( 'Tab' !== ev.key ) {
			return;
		}
		var list = focusables( openModal.querySelector( '.wpship-modal__box' ) );
		if ( ! list.length ) {
			ev.preventDefault();
			return;
		}
		var first = list[ 0 ];
		var last = list[ list.length - 1 ];
		if ( ev.shiftKey && ( document.activeElement === first || ! openModal.contains( document.activeElement ) ) ) {
			ev.preventDefault();
			last.focus();
		} else if ( ! ev.shiftKey && document.activeElement === last ) {
			ev.preventDefault();
			first.focus();
		}
	} );

	root.addEventListener( 'click', function ( ev ) {
		var closer = ev.target.closest( '[data-wpship-close]' );
		if ( closer && openModal && openModal.contains( closer ) ) {
			ev.preventDefault();
			hide( openModal );
			return;
		}
		var open = ev.target.closest( '[data-wpship-open]' );
		if ( open ) {
			var modal = document.getElementById( open.getAttribute( 'data-wpship-open' ) );
			if ( modal ) {
				ev.preventDefault();
				show( modal, open );
			}
			return;
		}
		var revoke = ev.target.closest( '[data-wpship-revoke]' );
		if ( revoke ) {
			var dlg = document.getElementById( 'wpship-revoke-dialog' );
			if ( ! dlg ) {
				return;
			}
			ev.preventDefault();
			dlg.querySelector( '[data-wpship-revoke-key]' ).value = revoke.getAttribute( 'data-wpship-revoke' );
			var label = revoke.getAttribute( 'data-wpship-label' ) || '';
			var title = dlg.querySelector( '[data-wpship-revoke-title]' );
			if ( label && i18n.revokeTitle ) {
				title.textContent = i18n.revokeTitle.replace( '%s', label );
			}
			// Focus Cancel first: revoking can't be undone.
			show( dlg, revoke, dlg.querySelector( '[data-wpship-close].button' ) );
		}
	} );

	// New key dialog -------------------------------------------------------

	var newKey = document.getElementById( 'wpship-newkey-dialog' );
	if ( newKey ) {
		// The key was made by a form post. Make a reload show the page, not post again.
		if ( window.history && window.history.replaceState && i18n.pageUrl ) {
			window.history.replaceState( null, '', i18n.pageUrl );
		}
		var ack = newKey.querySelector( '[data-wpship-ack]' );
		var done = newKey.querySelector( '[data-wpship-done]' );
		var reveal = newKey.querySelector( '[data-wpship-reveal]' );
		var secret = newKey.querySelector( '[data-wpship-secret]' );
		var mask = secret ? secret.querySelector( '.wpship-js-only' ) : null;

		function syncDone() {
			var ok = ack && ack.checked;
			done.setAttribute( 'aria-disabled', ok ? 'false' : 'true' );
			if ( ok ) {
				newKey.removeAttribute( 'data-wpship-locked' );
			} else {
				newKey.setAttribute( 'data-wpship-locked', '' );
			}
		}
		if ( ack && done ) {
			ack.addEventListener( 'change', syncDone );
			done.addEventListener( 'click', function ( ev ) {
				if ( ! ack.checked ) {
					ev.preventDefault();
				}
			} );
			syncDone();
		}
		if ( reveal && secret && mask ) {
			var dots = mask.textContent;
			reveal.addEventListener( 'click', function () {
				var on = 'true' !== reveal.getAttribute( 'aria-pressed' );
				reveal.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
				reveal.classList.toggle( 'wpship-revealed', on );
				var label = on ? ( i18n.hide || 'Hide secret' ) : ( i18n.show || 'Show secret' );
				reveal.setAttribute( 'aria-label', label );
				reveal.setAttribute( 'title', label );
				mask.textContent = on ? secret.getAttribute( 'data-wpship-secret' ) : dots;
				mask.setAttribute( 'aria-hidden', on ? 'false' : 'true' );
				secret.classList.toggle( 'wpship-revealed-text', on );
			} );
		}
		newKey.hidden = false;
		show( newKey, null, newKey.querySelector( '[data-wpship-copy]' ) );
	}
}() );
