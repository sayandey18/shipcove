/*
 * Shipcove Receiver: Settings › Shipcove. Copy buttons, the create, revoke and
 * new-key dialogs, and showing the new secret. No dependencies.
 */
( function () {
	'use strict';

	var root = document.querySelector( '.shipcove-admin' );
	if ( ! root ) {
		return;
	}
	root.classList.add( 'shipcove-js' );
	var i18n = window.shipcoveAdmin || {};
	var live = root.querySelector( '[data-shipcove-live]' );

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

	// The bubble that says "Copied" over an icon button. Fixed to the window, so
	// a scrolling table or dialog can't cut it off.
	var tip = document.createElement( 'div' );
	tip.className = 'shipcove-tooltip';
	tip.setAttribute( 'aria-hidden', 'true' ); // The live region announces it.
	tip.hidden = true;
	root.appendChild( tip );
	var undoCopied = null;
	var copiedTimer = 0;

	function showTip( btn, text ) {
		tip.textContent = text;
		tip.hidden = false;
		var at = btn.getBoundingClientRect();
		var width = tip.offsetWidth;
		var height = tip.offsetHeight;
		var viewport = document.documentElement.clientWidth;
		var left = at.left + ( at.width - width ) / 2;
		var top = at.top - height - 6;
		tip.style.left = Math.max( 8, Math.min( left, viewport - width - 8 ) ) + 'px';
		tip.style.top = ( top < 8 ? at.bottom + 6 : top ) + 'px';
	}

	function clearCopied() {
		window.clearTimeout( copiedTimer );
		tip.hidden = true;
		if ( undoCopied ) {
			undoCopied();
			undoCopied = null;
		}
	}

	window.addEventListener( 'scroll', function () {
		tip.hidden = true;
	}, true );

	function flashCopied( btn, ok ) {
		clearCopied();
		var message = ok ? ( i18n.copied || 'Copied' ) : ( i18n.copyFailed || 'Could not copy.' );
		var textNode = null;
		if ( ! btn.getAttribute( 'aria-label' ) ) {
			// A button with words: swap the last text node for a moment.
			for ( var i = btn.childNodes.length - 1; i >= 0; i-- ) {
				if ( 3 === btn.childNodes[ i ].nodeType && btn.childNodes[ i ].textContent.trim() ) {
					textNode = btn.childNodes[ i ];
					break;
				}
			}
		}
		var before = textNode ? textNode.textContent : null;
		var title = btn.getAttribute( 'title' );
		if ( ok ) {
			btn.classList.add( 'shipcove-copied' );
		}
		if ( ok && textNode ) {
			btn.style.minWidth = btn.offsetWidth + 'px'; // Keep the button's size.
			textNode.textContent = message;
		} else {
			btn.removeAttribute( 'title' ); // Or the browser's own tooltip covers ours.
			showTip( btn, message );
		}
		announce( message );
		undoCopied = function () {
			btn.classList.remove( 'shipcove-copied' );
			btn.style.minWidth = '';
			if ( textNode ) {
				textNode.textContent = before;
			}
			if ( null !== title ) {
				btn.setAttribute( 'title', title );
			}
		};
		copiedTimer = window.setTimeout( clearCopied, 1600 );
	}

	root.addEventListener( 'click', function ( ev ) {
		var btn = ev.target.closest( '[data-shipcove-copy]' );
		if ( ! btn || ! root.contains( btn ) ) {
			return;
		}
		ev.preventDefault();
		copyText( btn.getAttribute( 'data-shipcove-copy' ) ).then( function ( ok ) {
			flashCopied( btn, ok );
		} );
	} );

	// Clicking the connection string selects all of it.
	root.querySelectorAll( '[data-shipcove-select]' ).forEach( function ( el ) {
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
		document.body.classList.add( 'shipcove-modal-open' );
		openModal = modal;
		var box = modal.querySelector( '.shipcove-modal__box' );
		var target = focusEl || focusables( box )[ 0 ] || box;
		window.setTimeout( function () {
			target.focus();
		}, 0 );
	}

	function hide( modal ) {
		clearCopied();
		modal.hidden = true;
		modal.classList.remove( 'is-open' );
		document.body.classList.remove( 'shipcove-modal-open' );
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
			if ( ! openModal.hasAttribute( 'data-shipcove-locked' ) ) {
				ev.preventDefault();
				hide( openModal );
			}
			return;
		}
		if ( 'Tab' !== ev.key ) {
			return;
		}
		var list = focusables( openModal.querySelector( '.shipcove-modal__box' ) );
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
		var closer = ev.target.closest( '[data-shipcove-close]' );
		if ( closer && openModal && openModal.contains( closer ) ) {
			ev.preventDefault();
			hide( openModal );
			return;
		}
		var open = ev.target.closest( '[data-shipcove-open]' );
		if ( open ) {
			var modal = document.getElementById( open.getAttribute( 'data-shipcove-open' ) );
			if ( modal ) {
				ev.preventDefault();
				show( modal, open );
			}
			return;
		}
		var revoke = ev.target.closest( '[data-shipcove-revoke]' );
		if ( revoke ) {
			var dlg = document.getElementById( 'shipcove-revoke-dialog' );
			if ( ! dlg ) {
				return;
			}
			ev.preventDefault();
			dlg.querySelector( '[data-shipcove-revoke-key]' ).value = revoke.getAttribute( 'data-shipcove-revoke' );
			var label = revoke.getAttribute( 'data-shipcove-label' ) || '';
			var title = dlg.querySelector( '[data-shipcove-revoke-title]' );
			if ( label && i18n.revokeTitle ) {
				title.textContent = i18n.revokeTitle.replace( '%s', label );
			}
			// Focus Cancel first: revoking can't be undone.
			show( dlg, revoke, dlg.querySelector( '[data-shipcove-close].button' ) );
		}
	} );

	// New key dialog -------------------------------------------------------

	var newKey = document.getElementById( 'shipcove-newkey-dialog' );
	if ( newKey ) {
		// The key was made by a form post. Make a reload show the page, not post again.
		if ( window.history && window.history.replaceState && i18n.pageUrl ) {
			window.history.replaceState( null, '', i18n.pageUrl );
		}
		var ack = newKey.querySelector( '[data-shipcove-ack]' );
		var done = newKey.querySelector( '[data-shipcove-done]' );
		var reveal = newKey.querySelector( '[data-shipcove-reveal]' );
		var secret = newKey.querySelector( '[data-shipcove-secret]' );
		var mask = secret ? secret.querySelector( '.shipcove-js-only' ) : null;

		function syncDone() {
			var ok = ack && ack.checked;
			done.setAttribute( 'aria-disabled', ok ? 'false' : 'true' );
			if ( ok ) {
				newKey.removeAttribute( 'data-shipcove-locked' );
			} else {
				newKey.setAttribute( 'data-shipcove-locked', '' );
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
				reveal.classList.toggle( 'shipcove-revealed', on );
				var label = on ? ( i18n.hide || 'Hide secret' ) : ( i18n.show || 'Show secret' );
				reveal.setAttribute( 'aria-label', label );
				reveal.setAttribute( 'title', label );
				mask.textContent = on ? secret.getAttribute( 'data-shipcove-secret' ) : dots;
				mask.setAttribute( 'aria-hidden', on ? 'false' : 'true' );
				secret.classList.toggle( 'shipcove-revealed-text', on );
			} );
		}
		newKey.hidden = false;
		show( newKey, null, newKey.querySelector( '[data-shipcove-copy]' ) );
	}
}() );
