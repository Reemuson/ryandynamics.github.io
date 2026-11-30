(function () {
	var labelize = function (value) {
		var specialLabels = {
			'3d-printing': '3D Printing',
			'pcb-design': 'PCB Design',
			'corexz': 'CoreXZ',
			'field-equipment': 'Field Equipment',
			'printer-modification': 'Printer Modification',
			'enclosure-design': 'Enclosure Design',
			'filament-storage': 'Filament Storage',
			'cable-harnesses': 'Cable Harnesses',
			'printer-selection': 'Printer Selection',
			'material-selection': 'Material Selection',
			'functional-parts': 'Functional Parts',
			'hardware-design': 'Hardware Design'
		};

		if (specialLabels[value]) {
			return specialLabels[value];
		}

		return value.split('-').map(function (word) {
			return word.charAt(0).toUpperCase() + word.slice(1);
		}).join(' ');
	};

	var makeFilterButton = function (label, value, group, active) {
		var button = document.createElement('button');
		button.type = 'button';
		button.className = 'filter-button';
		button.textContent = label;
		button.setAttribute('data-filter-value', value);
		button.setAttribute('aria-pressed', active ? 'true' : 'false');

		if (active) {
			button.classList.add('is-active');
		}

		group.appendChild(button);
		return button;
	};

	var setupProjectFilters = function () {
		var page = document.querySelector('.projects-and-insights');
		var controls = document.querySelector('[data-filter-controls]');
		var kindGroup = document.querySelector('[data-filter-kinds]');
		var tagGroup = document.querySelector('[data-filter-tags]');
		var sortGroup = document.querySelector('[data-filter-sort]');
		var count = document.querySelector('[data-filter-count]');
		var empty = document.querySelector('[data-filter-empty]');
		var cards = Array.prototype.slice.call(document.querySelectorAll('[data-filter-item]'));
		var sections = Array.prototype.slice.call(document.querySelectorAll('[data-filter-section]'));

		if (!page || !controls || !kindGroup || !tagGroup || !sortGroup || !cards.length) {
			return;
		}

		var params = new URLSearchParams(window.location.search);
		var queryTags = [];
		var queryKind = params.get('kind');
		var querySort = params.get('sort');

		if (params.get('tag')) {
			queryTags.push(params.get('tag'));
		}

		if (params.get('tags')) {
			queryTags = queryTags.concat(params.get('tags').split(','));
		}

		var state = {
			kind: queryKind === 'project' || queryKind === 'insight' ? queryKind : 'all',
			tags: queryTags.map(function (tag) { return tag.trim(); }).filter(Boolean),
			sort: querySort === 'asc' ? 'asc' : 'desc'
		};
		var tags = [];

		cards.forEach(function (card) {
			var cardTags = (card.getAttribute('data-filter-tags') || '')
				.split(',')
				.map(function (tag) { return tag.trim(); })
				.filter(Boolean);

			cardTags.forEach(function (tag) {
				if (tags.indexOf(tag) === -1) {
					tags.push(tag);
				}
			});
		});

		tags.sort();
		state.tags = state.tags.filter(function (tag, index) {
			return tags.indexOf(tag) !== -1 && state.tags.indexOf(tag) === index;
		});
		controls.setAttribute('aria-hidden', 'false');

		if (state.kind !== 'all' || state.tags.length || state.sort !== 'desc') {
			controls.open = true;
		}

		makeFilterButton('All', 'all', kindGroup, state.kind === 'all');
		makeFilterButton('Projects', 'project', kindGroup, state.kind === 'project');
		makeFilterButton('Insights', 'insight', kindGroup, state.kind === 'insight');
		makeFilterButton('Clear topics', 'all', tagGroup, state.tags.length === 0);

		tags.forEach(function (tag) {
			makeFilterButton(labelize(tag), tag, tagGroup, state.tags.indexOf(tag) !== -1);
		});

		makeFilterButton('Newest', 'desc', sortGroup, state.sort === 'desc');
		makeFilterButton('Oldest', 'asc', sortGroup, state.sort === 'asc');

		var setButtonActive = function (button, active) {
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-pressed', active ? 'true' : 'false');
		};

		var updateSingleSelectButtons = function (group, currentValue) {
			Array.prototype.forEach.call(group.querySelectorAll('.filter-button'), function (button) {
				setButtonActive(button, button.getAttribute('data-filter-value') === currentValue);
			});
		};

		var updateTagButtons = function () {
			Array.prototype.forEach.call(tagGroup.querySelectorAll('.filter-button'), function (button) {
				var value = button.getAttribute('data-filter-value');
				var active = value === 'all' ? state.tags.length === 0 : state.tags.indexOf(value) !== -1;

				setButtonActive(button, active);
			});
		};

		var updateUrl = function () {
			var url = new URL(window.location.href);

			url.searchParams.delete('tag');
			url.searchParams.delete('tags');
			url.searchParams.delete('kind');
			url.searchParams.delete('sort');

			if (state.tags.length === 1) {
				url.searchParams.set('tag', state.tags[0]);
			} else if (state.tags.length > 1) {
				url.searchParams.set('tags', state.tags.join(','));
			}

			if (state.kind !== 'all') {
				url.searchParams.set('kind', state.kind);
			}

			if (state.sort !== 'desc') {
				url.searchParams.set('sort', state.sort);
			}

			window.history.replaceState({}, '', url.pathname + url.search + url.hash);
		};

		var sortCards = function () {
			sections.forEach(function (section) {
				var grid = section.querySelector('.wrapper-card');

				if (!grid) {
					return;
				}

				Array.prototype.slice.call(grid.querySelectorAll('[data-filter-item]'))
					.sort(function (a, b) {
						var aDate = Date.parse(a.getAttribute('data-filter-date') || '') || 0;
						var bDate = Date.parse(b.getAttribute('data-filter-date') || '') || 0;

						return state.sort === 'asc' ? aDate - bDate : bDate - aDate;
					})
					.forEach(function (card) {
						grid.appendChild(card);
					});
			});
		};

		var applyFilters = function () {
			var visible = 0;

			sortCards();

			cards.forEach(function (card) {
				var kind = card.getAttribute('data-filter-kind');
				var cardTags = (card.getAttribute('data-filter-tags') || '')
					.split(',')
					.map(function (tag) { return tag.trim(); })
					.filter(Boolean);
				var kindMatch = state.kind === 'all' || state.kind === kind;
				var tagMatch = state.tags.length === 0 || state.tags.some(function (tag) {
					return cardTags.indexOf(tag) !== -1;
				});
				var show = kindMatch && tagMatch;

				card.hidden = !show;

				if (show) {
					visible += 1;
				}
			});

			if (count) {
				count.textContent = visible + ' item' + (visible === 1 ? '' : 's');
			}

			sections.forEach(function (section) {
				var sectionVisible = Array.prototype.some.call(section.querySelectorAll('[data-filter-item]'), function (card) {
					return !card.hidden;
				});

				section.hidden = !sectionVisible;
			});

			if (empty) {
				empty.hidden = visible !== 0;
			}

			updateSingleSelectButtons(kindGroup, state.kind);
			updateSingleSelectButtons(sortGroup, state.sort);
			updateTagButtons();
			updateUrl();
		};

		kindGroup.addEventListener('click', function (event) {
			var button = event.target.closest('.filter-button');

			if (button) {
				state.kind = button.getAttribute('data-filter-value');
				applyFilters();
			}
		});

		tagGroup.addEventListener('click', function (event) {
			var button = event.target.closest('.filter-button');

			if (button) {
				var value = button.getAttribute('data-filter-value');

				if (value === 'all') {
					state.tags = [];
				} else if (state.tags.indexOf(value) === -1) {
					state.tags.push(value);
				} else {
					state.tags = state.tags.filter(function (tag) {
						return tag !== value;
					});
				}

				applyFilters();
			}
		});

		sortGroup.addEventListener('click', function (event) {
			var button = event.target.closest('.filter-button');

			if (button) {
				state.sort = button.getAttribute('data-filter-value');
				applyFilters();
			}
		});

		applyFilters();
	};

	var setupContactForms = function () {
		Array.prototype.forEach.call(document.querySelectorAll('[data-contact-form]'), function (form) {
			var button = form.querySelector('[type="submit"]');
			var status = form.querySelector('[data-form-status]');
			var defaultLabel = button ? button.getAttribute('data-submit-label') || button.textContent : '';
			var fields = Array.prototype.slice.call(form.querySelectorAll('input, select, textarea'));
			var savedFields = Array.prototype.slice.call(form.querySelectorAll('[data-save-field]'));
			var recaptchaField = form.querySelector('[data-recaptcha-token]');
			var recaptchaSiteKey = form.getAttribute('data-recaptcha-sitekey');
			var recaptchaAction = form.getAttribute('data-recaptcha-action') || 'submit';
			var successRedirect = form.getAttribute('data-success-redirect') || '';
			var debugConsole = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
			var storageKey = 'contact-form:' + window.location.pathname;
			var recaptchaPromise = null;

			var loadRecaptcha = function () {
				if (window.grecaptcha && typeof window.grecaptcha.execute === 'function') {
					return Promise.resolve(window.grecaptcha);
				}

				if (recaptchaPromise) {
					return recaptchaPromise;
				}

				recaptchaPromise = new Promise(function (resolve, reject) {
					var script = document.createElement('script');
					script.src = 'https://www.google.com/recaptcha/api.js?render=' + encodeURIComponent(recaptchaSiteKey);
					script.async = true;
					script.defer = true;
					script.onload = function () { waitForRecaptcha().then(resolve, reject); };
					script.onerror = function () { reject(new Error('Could not load reCAPTCHA')); };
					document.head.appendChild(script);
				});

				return recaptchaPromise;
			};

			var getSavedDraft = function () {
				try {
					return JSON.parse(window.sessionStorage.getItem(storageKey) || '{}');
				} catch (error) {
					return {};
				}
			};

			var saveDraft = function () {
				var draft = {};

				savedFields.forEach(function (field) {
					if (field.name) {
						draft[field.name] = field.value;
					}
				});

				try {
					window.sessionStorage.setItem(storageKey, JSON.stringify(draft));
				} catch (error) {
					// Ignore storage failures; the form still submits normally.
				}
			};

			var restoreDraft = function () {
				var draft = getSavedDraft();

				savedFields.forEach(function (field) {
					if (field.name && Object.prototype.hasOwnProperty.call(draft, field.name) && !field.value) {
						field.value = draft[field.name];
					}
				});
			};

			var setStatus = function (message, type) {
				if (!status) {
					return;
				}

				status.textContent = message;
				status.classList.toggle('is-success', type === 'success');
				status.classList.toggle('is-error', type === 'error');
			};

			var getFieldError = function (field) {
				var container = field.closest('.field, .fieldtext');

				return container ? container.querySelector('[data-field-error]') : null;
			};

			var setFieldError = function (field) {
				var error = getFieldError(field);
				var invalid = !field.validity.valid;

				field.classList.toggle('is-invalid', invalid);
				field.setAttribute('aria-invalid', invalid ? 'true' : 'false');

				if (error) {
					error.textContent = invalid ? field.validationMessage : '';
				}
			};

			var updateCharacterCounts = function () {
				Array.prototype.forEach.call(form.querySelectorAll('[data-character-count]'), function (counter) {
					var field = document.getElementById(counter.getAttribute('data-character-count'));

					if (!field) {
						return;
					}

					var min = field.getAttribute('minlength');
					var suffix = min ? ' / ' + min + ' minimum' : '';
					counter.textContent = field.value.length + suffix;
				});
			};

			var resetSubmitButton = function () {
				if (button) {
					button.disabled = false;
					button.textContent = defaultLabel;
				}
			};

			var debugLog = function (level, message, details) {
				if (!debugConsole || !window.console) {
					return;
				}

				var logger = window.console[level] || window.console.log;

				if (details !== undefined) {
					logger.call(window.console, '[contact form] ' + message, details);
					return;
				}

				logger.call(window.console, '[contact form] ' + message);
			};

			var waitForRecaptcha = function () {
				return new Promise(function (resolve, reject) {
					var startedAt = Date.now();
					var timeoutMs = 10000;

					var tick = function () {
						if (window.grecaptcha &&
							typeof window.grecaptcha.ready === 'function' &&
							typeof window.grecaptcha.execute === 'function') {
							resolve(window.grecaptcha);
							return;
						}

						if (Date.now() - startedAt >= timeoutMs) {
							reject(new Error('reCAPTCHA timed out'));
							return;
						}

						window.setTimeout(tick, 100);
					};

					tick();
				});
			};

			var submitFormData = function () {
				return window.fetch(form.action, {
					method: form.method || 'POST',
					body: new window.FormData(form),
					headers: {
						Accept: 'application/json'
					}
				});
			};

			restoreDraft();
			updateCharacterCounts();
			debugLog('debug', 'initialized', {
				recaptchaLoaded: !!(window.grecaptcha && typeof window.grecaptcha.ready === 'function' && typeof window.grecaptcha.execute === 'function'),
				recaptchaAction: recaptchaAction,
				hasSiteKey: !!recaptchaSiteKey
			});

			fields.forEach(function (field) {
				field.addEventListener('blur', function () {
					setFieldError(field);
				});
			});

			form.addEventListener('submit', function (event) {
				if (!form.checkValidity()) {
					var firstInvalid = form.querySelector(':invalid');

					event.preventDefault();
					fields.forEach(setFieldError);
					setStatus('Please check the highlighted fields.', 'error');
					debugLog('warn', 'blocked by HTML validation', firstInvalid ? firstInvalid.name || firstInvalid.id || firstInvalid.tagName : 'unknown field');

					if (firstInvalid) {
						firstInvalid.focus();
					}

					return;
				}

				event.preventDefault();
				setStatus('Verifying enquiry...', '');
				debugLog('debug', 'submit started');

				if (button) {
					button.disabled = true;
					button.textContent = 'Verifying...';
				}

				// Grab a fresh v3 token right before submit because tokens expire quickly.
				loadRecaptcha()
					.then(function (grecaptcha) {
						if (!recaptchaSiteKey) {
							throw new Error('Missing reCAPTCHA site key');
						}

						debugLog('debug', 'requesting v3 token');
						return grecaptcha.execute(recaptchaSiteKey, { action: recaptchaAction });
					})
					.then(function (token) {
						if (recaptchaField) {
							recaptchaField.value = token;
						}

						debugLog('info', 'token received, submitting form');
						return submitFormData();
					})
					.then(function (response) {
						if (!response.ok) {
							throw new Error('Form submission failed');
						}

						debugLog('info', 'submission accepted', {
							status: response.status,
							redirect: successRedirect
						});

						if (successRedirect) {
							window.location.assign(successRedirect);
							return;
						}

						form.reset();
						setStatus('Thanks, your enquiry has been sent.', 'success');
						resetSubmitButton();
					})
					.catch(function (error) {
						if (recaptchaField) {
							recaptchaField.value = '';
						}

						setStatus('Your enquiry could not be sent. Please check your connection and try again later.', 'error');
						resetSubmitButton();
						debugLog('error', 'submission failed', error);
					});
			});

			form.addEventListener('input', function () {
				saveDraft();
				updateCharacterCounts();

				if (status && status.classList.contains('is-error')) {
					setStatus('', '');
				}
			});

			form.addEventListener('change', function () {
				saveDraft();
			});
		});
	};

	setupProjectFilters();
	setupContactForms();
}());
