(() => {
	const marquee = document.querySelector('.marquee');
	if (!marquee) return;

	const track = marquee.querySelector('.marquee-track');
	let originals = [...track.children];
	const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const INFO_GAP_PX = 28;

	const baseVelocity = reduceMotion ? 0 : Number(marquee.dataset.speed || -7) * 8;
	const friction = Number(marquee.dataset.friction || 5);

	let loopWidth = 0;
	let x = 0;
	let boost = 0;
	let dragging = false;
	let lastPointerX = 0;
	let lastPointerTime = 0;
	let dragVelocity = 0;
	let lastFrame = performance.now();

	function fitBelowInformation() {
		const info = document.getElementById('information');
		if (!info) return;
		const wasHidden = info.hidden;
		if (wasHidden) {
			info.style.visibility = 'hidden';
			info.hidden = false;
		}
		const height = info.getBoundingClientRect().height;
		if (wasHidden) {
			info.hidden = true;
			info.style.visibility = '';
		}
		document.documentElement.style.setProperty('--marquee-max-height', `max(40svh, calc(100svh - ${height + INFO_GAP_PX}px))`);
	}

	function layout() {
		fitBelowInformation();
		track.querySelectorAll('[data-clone]').forEach((node) => node.remove());
		loopWidth = originals.reduce((sum, node) => sum + node.getBoundingClientRect().width, 0);
		if (!loopWidth) return;

		while (track.scrollWidth < loopWidth + window.innerWidth * 2) {
			originals.forEach((node) => {
				const clone = node.cloneNode(true);
				clone.dataset.clone = '';
				clone.setAttribute('aria-hidden', 'true');
				track.appendChild(clone);
			});
		}
	}

	function wrap() {
		if (!loopWidth) return;
		x = ((x % loopWidth) + loopWidth) % loopWidth - loopWidth;
	}

	function frame(now) {
		const dt = Math.min((now - lastFrame) / 1000, 0.1);
		lastFrame = now;

		if (!dragging) {
			x += (baseVelocity + boost) * dt;
			boost *= Math.exp(-friction * dt);
		}

		wrap();
		track.style.transform = `translate3d(${x}px, 0, 0)`;
		requestAnimationFrame(frame);
	}

	marquee.addEventListener('wheel', (event) => {
		event.preventDefault();
		boost -= (event.deltaY + event.deltaX) * 4;
	}, { passive: false });

	// A press only becomes a drag once it moves a few pixels, so a plain click still opens the project under it.
	const DRAG_THRESHOLD_PX = 5;
	let pressed = false;
	let pressX = 0;
	let dragged = false;

	marquee.addEventListener('pointerdown', (event) => {
		pressed = true;
		dragged = false;
		pressX = event.clientX;
		dragVelocity = 0;
		lastPointerX = event.clientX;
		lastPointerTime = performance.now();
	});

	marquee.addEventListener('pointermove', (event) => {
		if (!pressed) return;
		if (!dragging) {
			if (Math.abs(event.clientX - pressX) < DRAG_THRESHOLD_PX) return;
			dragging = true;
			dragged = true;
			marquee.classList.add('is-dragging');
			marquee.setPointerCapture(event.pointerId);
		}
		const now = performance.now();
		const dx = event.clientX - lastPointerX;
		const elapsed = Math.max((now - lastPointerTime) / 1000, 0.001);
		x += dx;
		dragVelocity = dx / elapsed;
		lastPointerX = event.clientX;
		lastPointerTime = now;
	});

	function endDrag() {
		pressed = false;
		if (!dragging) return;
		dragging = false;
		boost = dragVelocity - baseVelocity;
		marquee.classList.remove('is-dragging');
	}

	marquee.addEventListener('pointerup', endDrag);
	marquee.addEventListener('pointercancel', endDrag);

	marquee.addEventListener('click', (event) => {
		if (!dragged) return;
		event.preventDefault();
		dragged = false;
	}, true);

	marquee.addEventListener('dragstart', (event) => event.preventDefault());

	// Home strip: a random set of project thumbnails, read from the section pages so it stays in sync with them.
	const SECTIONS = [
		{ name: 'Architecture', url: 'architecture.html' },
		{ name: 'Art', url: 'art.html' },
		{ name: 'Design', url: 'design.html' },
	];
	const ITEM_COUNT = 6;
	// Every section shows at least once; the rest of the six are picked at random from all projects.
	const MIN_PER_SECTION = 1;
	// Each tier caps both height (share of the max height) and width (vw), so wide and tall images read as the same size.
	const TIERS = {
		large: { height: 1, width: 72 },
		medium: { height: 0.74, width: 52 },
		small: { height: 0.5, width: 36 },
	};
	// Architecture renders are mostly large; art leans smaller. Repeated names weight the random pick.
	const SECTION_TIERS = {
		Architecture: ['large', 'large', 'large', 'medium'],
		Art: ['small', 'small', 'medium', 'medium', 'large'],
		Design: ['large', 'medium', 'medium'],
	};
	// Wide images are center-cropped to at most this width:height so they can scale up to the full height.
	const MAX_ASPECT = 5 / 4;

	function shuffle(list) {
		const copy = [...list];
		for (let i = copy.length - 1; i > 0; i -= 1) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	async function loadSection({ name, url }) {
		const response = await fetch(url);
		if (!response.ok) throw new Error(`${url}: ${response.status}`);
		const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
		// A project marked data-home-strip="off" is left out; a .work-image marked data-home-strip picks its thumbnail.
		return [...doc.querySelectorAll('.work')].map((work, index) => {
			if (work.dataset.homeStrip === 'off') return null;
			const image = work.querySelector('.work-image[data-home-strip] img')
				|| work.querySelector('.work-image:not([data-thumb-only]) img');
			const title = work.querySelector('.work-title');
			if (!image || !title) return null;
			return {
				section: name,
				href: `${url}#open-${index + 1}`,
				title: title.innerHTML.trim(),
				label: title.textContent.trim(),
				src: image.getAttribute('src'),
				srcset: image.getAttribute('srcset') || '',
				width: Number(image.getAttribute('width')) || 1,
				height: Number(image.getAttribute('height')) || 1,
			};
		}).filter(Boolean);
	}

	function pick(sections) {
		const chosen = [];
		const rest = [];
		sections.forEach((projects) => {
			const shuffled = shuffle(projects);
			chosen.push(...shuffled.slice(0, MIN_PER_SECTION));
			rest.push(...shuffled.slice(MIN_PER_SECTION));
		});
		chosen.push(...shuffle(rest).slice(0, Math.max(ITEM_COUNT - chosen.length, 0)));
		return shuffle(chosen);
	}

	function buildItem(project) {
		const options = SECTION_TIERS[project.section] || Object.keys(TIERS);
		const tier = TIERS[options[Math.floor(Math.random() * options.length)]];
		const item = document.createElement('a');
		item.className = 'marquee-item has-image';
		item.href = project.href;
		item.style.setProperty('--scale', tier.height);
		item.style.setProperty('--tier-width', `${tier.width}vw`);
		const aspect = Math.min(project.width / project.height, MAX_ASPECT);
		item.style.setProperty('--ratio', aspect);
		item.style.setProperty('--aspect', aspect);
		item.setAttribute('aria-label', `${project.label}, ${project.section}`);
		item.innerHTML = `<img src="${project.src}"${project.srcset ? ` srcset="${project.srcset}" sizes="72vw"` : ''} width="${project.width}" height="${project.height}" alt="" draggable="false"><span class="marquee-caption"><span class="marquee-title">${project.title}</span><span class="marquee-section">${project.section}</span></span>`;
		return item;
	}

	Promise.all(SECTIONS.map(loadSection)).then((sections) => {
		const items = pick(sections).map(buildItem);
		if (!items.length) return;
		track.replaceChildren(...items);
		originals = items;
		layout();
	}).catch(() => {});

	let resizeTimer;
	window.addEventListener('resize', () => {
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(layout, 150);
	});

	layout();
	document.fonts.ready.then(layout);
	requestAnimationFrame(frame);
})();

(() => {
	const CLOSE_FADE_MS = 220;
	let openOverlay = null;

	function open(overlay) {
		if (openOverlay === overlay) return;
		if (openOverlay) close({ updateHash: false });
		overlay.hidden = false;
		overlay.scrollTop = 0;
		requestAnimationFrame(() => overlay.classList.add('is-open'));
		openOverlay = overlay;
		document.documentElement.classList.add('overlay-open');
		if (!overlay.hasAttribute('data-no-hash') && location.hash !== `#${overlay.id}`) {
			history.pushState(null, '', `#${overlay.id}`);
		}
	}

	function close({ updateHash = true } = {}) {
		if (!openOverlay) return;
		const overlay = openOverlay;
		openOverlay = null;
		overlay.classList.remove('is-open');
		document.documentElement.classList.remove('overlay-open');
		setTimeout(() => {
			if (openOverlay !== overlay) overlay.hidden = true;
		}, CLOSE_FADE_MS);
		if (updateHash && location.hash === `#${overlay.id}`) {
			history.pushState(null, '', location.pathname + location.search);
		}
	}

	function syncWithHash() {
		const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
		if (target && target.classList.contains('overlay') && !target.hasAttribute('data-no-hash')) open(target);
		else if (openOverlay && !openOverlay.hasAttribute('data-no-hash')) close({ updateHash: false });
	}

	document.addEventListener('click', (event) => {
		const opener = event.target.closest('[data-overlay-open]');
		if (opener) {
			event.preventDefault();
			const target = document.getElementById(opener.dataset.overlayOpen);
			if (openOverlay === target) close();
			else open(target);
			return;
		}

		if (event.target.closest('[data-overlay-close]') || (openOverlay && !event.target.closest('.overlay-content'))) {
			event.preventDefault();
			close();
		}
	});

	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') close();
	});

	window.addEventListener('popstate', syncWithHash);
	syncWithHash();
})();

(() => {
	if (document.documentElement.dataset.page !== 'home') return;
	const title = document.querySelector('.site-title');
	if (!title) return;

	title.addEventListener('click', (event) => {
		event.preventDefault();
		if (location.hash) history.replaceState(null, '', location.pathname + location.search);
		location.reload();
	});
})();

(() => {
	const overlay = document.getElementById('project');
	if (!overlay) return;

	const CAPTION_FADE_MS = 180;
	const info = overlay.querySelector('.project-info');
	const caption = overlay.querySelector('.project-caption');
	const gallery = overlay.querySelector('.project-gallery');
	let figures = [];
	let defaultCaption = null;
	let activeKey = null;
	let swapTimer;
	let ticking = false;

	const PLAY_ICON = '<svg viewBox="0 0 10 12" aria-hidden="true"><path d="M0 0L10 6L0 12Z"/></svg>';
	const PAUSE_ICON = '<svg viewBox="0 0 10 12" aria-hidden="true"><path d="M0 0h3.5v12H0zM6.5 0H10v12H6.5z"/></svg>';

	function formatTime(seconds) {
		const whole = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
		return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
	}

	// Builds the minimal player for each .audio-player[data-src]; `live` is false for the hidden measuring copy.
	function setupPlayers(root, live = true) {
		root.querySelectorAll('.audio-player').forEach((player) => {
			player.innerHTML = `<span class="audio-label">Connected audio</span><span class="audio-controls"><button type="button" class="audio-toggle" aria-label="Play connected audio">${PLAY_ICON}</button><span class="audio-track"><span class="audio-progress"></span></span><span class="audio-time">0:00</span></span>`;
			if (!live) return;

			const audio = new Audio();
			audio.preload = 'metadata';
			audio.src = player.dataset.src;
			player.audio = audio;
			const toggle = player.querySelector('.audio-toggle');
			const track = player.querySelector('.audio-track');
			const progress = player.querySelector('.audio-progress');
			const time = player.querySelector('.audio-time');

			const render = () => {
				const fraction = audio.duration ? audio.currentTime / audio.duration : 0;
				progress.style.transform = `scaleX(${fraction})`;
				time.textContent = audio.currentTime > 0 ? `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}` : formatTime(audio.duration);
			};
			const tick = () => {
				render();
				if (!audio.paused) requestAnimationFrame(tick);
			};

			audio.addEventListener('loadedmetadata', render);
			audio.addEventListener('play', () => {
				toggle.innerHTML = PAUSE_ICON;
				toggle.setAttribute('aria-label', 'Pause connected audio');
				player.classList.add('is-playing');
				tick();
			});
			audio.addEventListener('pause', () => {
				toggle.innerHTML = PLAY_ICON;
				toggle.setAttribute('aria-label', 'Play connected audio');
				player.classList.remove('is-playing');
				render();
			});
			audio.addEventListener('ended', () => {
				audio.currentTime = 0;
				render();
			});
			toggle.addEventListener('click', () => {
				if (audio.paused) audio.play();
				else audio.pause();
			});

			const seek = (event) => {
				if (!audio.duration) return;
				const rect = track.getBoundingClientRect();
				audio.currentTime = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1) * audio.duration;
				render();
			};
			track.addEventListener('pointerdown', (event) => {
				track.setPointerCapture(event.pointerId);
				seek(event);
			});
			track.addEventListener('pointermove', (event) => {
				if (track.hasPointerCapture(event.pointerId)) seek(event);
			});
		});
	}

	function stopAudio() {
		caption.querySelectorAll('.audio-player').forEach((player) => player.audio && player.audio.pause());
	}

	function showCaption(key, animate = true) {
		if (key === activeKey) return;
		activeKey = key;
		const source = key === -1 ? defaultCaption : figures[key].caption;
		clearTimeout(swapTimer);
		stopAudio();
		caption.classList.remove('is-visible');
		swapTimer = setTimeout(() => {
			caption.replaceChildren(source.cloneNode(true));
			setupPlayers(caption);
			caption.classList.add('is-visible');
		}, animate ? CAPTION_FADE_MS : 0);
	}

	new MutationObserver(() => {
		if (!overlay.classList.contains('is-open')) stopAudio();
	}).observe(overlay, { attributes: true, attributeFilter: ['class'] });

	// The description always shows; a captioned image's text appears below it and stays until the next captioned image reaches the reading line.
	// The line sits mid-screen, but slides to the top/bottom edge near the ends of the scroll so the first and last captions are always reachable.
	function updateCaption() {
		if (overlay.hidden) return;
		const bounds = gallery.getBoundingClientRect();
		const start = bounds.top + parseFloat(getComputedStyle(gallery).paddingTop);
		const height = bounds.bottom - start;
		const fromTop = gallery.scrollTop;
		const fromBottom = Math.max(gallery.scrollHeight - gallery.clientHeight - fromTop, 0);
		let offset = height / 2;
		if (fromTop + fromBottom < height) {
			offset = height * (fromTop / Math.max(fromTop + fromBottom, 1));
		} else {
			offset = Math.min(offset, fromTop * 3);
			offset = Math.max(offset, height - fromBottom * 3);
		}
		const line = start + offset + 1;
		let key = -1;
		figures.forEach(({ node, caption: text }, i) => {
			if (text && node.getBoundingClientRect().top <= line) key = i;
		});
		showCaption(key);
	}

	// Hovering an image (mouse only) shows its piece's caption: the nearest captioned image at or before it.
	// The caption stays after the pointer leaves, so it can be reached in the text column (e.g. to play audio).
	let pointer = null;

	function hoveredKey() {
		const target = document.elementFromPoint(pointer.x, pointer.y);
		const node = target && target.closest('.project-figure');
		const index = node ? figures.findIndex((figure) => figure.node === node) : -1;
		if (index === -1) return undefined;
		let key = -1;
		for (let i = 0; i <= index; i += 1) if (figures[i].caption) key = i;
		return key;
	}

	function refreshCaption() {
		if (overlay.hidden) return;
		if (!pointer) {
			updateCaption();
			return;
		}
		const key = hoveredKey();
		if (key !== undefined) showCaption(key);
	}

	// Sideways-scrolling rows fade at whichever edge has more to see.
	function updateRowEdges(row) {
		const overflow = row.scrollWidth - row.clientWidth;
		row.classList.toggle('fade-left', overflow > 1 && row.scrollLeft > 1);
		row.classList.toggle('fade-right', overflow > 1 && row.scrollLeft < overflow - 1);
		// The "more this way" arrow shows while a row can scroll and hasn't been scrolled yet.
		const figure = row.closest('.project-figure');
		if (figure) {
			figure.classList.toggle('row-has-more', overflow > 1);
			figure.classList.toggle('row-scrolled', row.scrollLeft > 1);
		}
	}

	function updateAllRowEdges() {
		gallery.querySelectorAll('.figure-row').forEach(updateRowEdges);
	}

	// Collection title lettering in the overlay (matches each collection's own branding).
	const AWG_LETTER_FONTS = [
		{ family: '"Charcoal"', rotate: -3 },
		{ family: '"Nighty"', rotate: 5 },
		{ family: '"Throwupz"', rotate: -2 },
		{ family: '"Neu Murale"', rotate: 0 },
		{ family: '"Slibinas"', rotate: -2 },
		{ family: '"Perspect"', rotate: -1 },
		{ family: '"Gallery"', rotate: 4 },
	];

	function styleTitle(title) {
		const font = title && title.dataset.titleFont;
		if (!font) return;
		title.classList.add(`title-font-${font}`);
		if (font !== 'awg') return;

		const text = title.textContent.trim();
		title.setAttribute('aria-label', text);
		let letterIndex = 0;
		title.replaceChildren(...[...text].map((char) => {
			const span = document.createElement('span');
			span.setAttribute('aria-hidden', 'true');
			span.textContent = char;
			if (char.trim()) {
				const { family, rotate } = AWG_LETTER_FONTS[letterIndex % AWG_LETTER_FONTS.length];
				span.className = 'title-letter';
				span.style.fontFamily = `${family}, var(--font-base)`;
				span.style.transform = `rotate(${rotate}deg)`;
				letterIndex += 1;
			}
			return span;
		}));
	}

	function populate(work) {
		figures = [...work.querySelectorAll('.work-image:not([data-thumb-only])')].map((button, figureIndex) => {
			const node = document.createElement('figure');
			node.className = 'project-figure';
			node.style.setProperty('--ratio', button.style.getPropertyValue('--ratio'));
			// data-size (full / large / medium / small) sets how much of the column an image may take, mirroring its weight in the portfolio.
			if (button.dataset.size) node.dataset.size = button.dataset.size;
			const images = button.querySelectorAll('img');
			if (images.length) {
				const frame = document.createElement('span');
				frame.className = images.length > 1 ? 'figure-frame figure-row' : 'figure-frame';
				// A single image's frame is exactly its displayed size (never upscaled, always fits on screen), so blank space beside it isn't part of the image.
				const naturalWidth = Number(images[0].getAttribute('width'));
				const naturalHeight = Number(images[0].getAttribute('height'));
				if (images.length === 1 && naturalWidth && naturalHeight) {
					frame.style.width = `min(calc(var(--fig-scale, 1) * 100%), ${naturalWidth}px, calc(var(--fig-scale, 1) * (100svh - var(--header-height) - 2rem) * ${naturalWidth / naturalHeight}))`;
				}
				// In a row, each image's share of the width keeps them all the same height.
				// Images marked data-stack (supporting graphics) are stacked in a narrow column at the end, at most half the row height each.
				const ratioOf = (image) => (Number(image.getAttribute('width')) / Number(image.getAttribute('height'))) || 1;
				const clones = [...images].map((image) => {
					// Lazy + async decoding: collections hold dozens of large photos, and decoding them all at once exhausts GPU memory (images paint black).
					const clone = image.cloneNode(true);
					// The list shows a lighter copy (srcset); the open project always uses the full-size file.
					clone.removeAttribute('srcset');
					clone.removeAttribute('sizes');
					clone.removeAttribute('fetchpriority');
					clone.classList.remove('is-loaded');
					clone.loading = figureIndex < 2 ? 'eager' : 'lazy';
					clone.decoding = 'async';
					clone.addEventListener('load', refreshCaption);
					return clone;
				});
				let rowRatio = 0;
				if (images.length > 1 && button.hasAttribute('data-slides')) {
					// Strip: the first image fills the frame; the rest sit right beside it, reached by scrolling sideways.
					const firstRatio = ratioOf(images[0]);
					frame.classList.add('figure-strip');
					frame.style.width = `min(calc(var(--fig-scale, 1) * 100%), calc(var(--fig-scale, 1) * (100svh - var(--header-height) - 2rem) * ${firstRatio}))`;
					frame.style.aspectRatio = String(firstRatio);
					frame.append(...clones);
				} else if (images.length > 1) {
					const stacked = clones.filter((clone) => clone.hasAttribute('data-stack'));
					clones.filter((clone) => !clone.hasAttribute('data-stack')).forEach((clone) => {
						clone.style.setProperty('--share', ratioOf(clone));
						rowRatio += ratioOf(clone);
						frame.append(clone);
					});
					if (stacked.length) {
						const share = 1 / Math.max(2, stacked.reduce((sum, clone) => sum + 1 / ratioOf(clone), 0));
						const stack = document.createElement('span');
						stack.className = 'figure-stack';
						stack.style.setProperty('--share', share);
						const inner = document.createElement('span');
						inner.className = 'figure-stack-inner';
						inner.append(...stacked);
						stack.append(inner);
						frame.append(stack);
						rowRatio += share;
					}
					frame.style.setProperty('--row-ratio', rowRatio);
				} else {
					frame.append(...clones);
				}
				// data-pan="N": a wide drawing shown N% of the screen tall, panned sideways (like a spread that bleeds past the page).
				if (button.dataset.pan) {
					frame.classList.add('figure-row', 'figure-strip', 'figure-pan');
					frame.style.width = '100%';
					frame.style.height = `min(calc(var(--pan-scale, 1) * ${Number(button.dataset.pan)}svh), (100svh - var(--header-height) - 2rem))`;
				}
				if (button.dataset.label) {
					const label = document.createElement('span');
					label.className = 'figure-label';
					label.textContent = button.dataset.label;
					frame.append(label);
				}
				node.append(frame);
				if (frame.classList.contains('figure-row')) {
					const hint = document.createElement('button');
					hint.type = 'button';
					hint.className = 'row-hint';
					hint.setAttribute('aria-label', 'Scroll to see more');
					hint.innerHTML = '&rarr;';
					node.append(hint);
				}
				node.classList.add('has-image');
			}
			const template = button.querySelector('template.image-caption');
			// data-caption="none" clears the changing caption from this image on (only the description shows).
			const blank = button.dataset.caption === 'none' ? document.createDocumentFragment() : null;
			return { node, caption: template ? template.content : blank };
		});
		gallery.replaceChildren(...figures.map(({ node }) => node));
		gallery.scrollTop = 0;

		const description = work.querySelector('.work-description').cloneNode(true);
		description.hidden = false;
		const workInfo = work.querySelector('.work-info').cloneNode(true);
		styleTitle(workInfo.querySelector('.work-title'));
		info.replaceChildren(workInfo, description);
		defaultCaption = document.createDocumentFragment();

		activeKey = null;
		pointer = null;
		showCaption(-1, false);
		// Scroll positions only apply once the overlay is visible, so reset them on the next frame.
		requestAnimationFrame(() => {
			gallery.scrollTop = 0;
			overlay.querySelector('.project-aside').scrollTop = 0;
			reserveCaptionHeight();
			updateAllRowEdges();
			updateCaption();
		});
	}

	// Size the caption box for its longest text so swapping captions never shifts the images.
	function reserveCaptionHeight() {
		if (overlay.hidden || !defaultCaption) return;
		const probe = document.createElement('div');
		probe.className = 'project-caption is-visible';
		probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:${caption.clientWidth}px;`;
		caption.after(probe);
		const sources = [defaultCaption, ...figures.map((figure) => figure.caption).filter(Boolean)];
		const tallest = Math.max(...sources.map((source) => {
			probe.replaceChildren(source.cloneNode(true));
			setupPlayers(probe, false);
			return probe.offsetHeight;
		}));
		probe.remove();
		caption.style.minHeight = `${tallest}px`;
	}

	window.addEventListener('resize', () => {
		reserveCaptionHeight();
		updateAllRowEdges();
	});

	// Capture phase so the gallery is filled before the shared overlay handler opens it.
	document.addEventListener('click', (event) => {
		const opener = event.target.closest('[data-project-open]');
		if (opener) populate(opener.closest('.work'));
	}, true);

	function scheduleRefresh() {
		if (ticking) return;
		ticking = true;
		requestAnimationFrame(() => {
			ticking = false;
			refreshCaption();
		});
	}

	// Capture so scrolling inside the gallery, a sideways row, or the whole overlay (phones) all update the caption.
	overlay.addEventListener('scroll', (event) => {
		if (event.target.classList && event.target.classList.contains('figure-row')) updateRowEdges(event.target);
		scheduleRefresh();
	}, { capture: true, passive: true });

	// Clicking the arrow nudges its row along by most of a view.
	gallery.addEventListener('click', (event) => {
		const hint = event.target.closest('.row-hint');
		if (!hint) return;
		event.stopPropagation();
		const row = hint.closest('.project-figure').querySelector('.figure-row');
		row.scrollBy({ left: row.clientWidth * 0.85, behavior: 'smooth' });
	});

	// Scrolling hands the caption back to the reading line; only moving the mouse makes hover count again.
	gallery.addEventListener('wheel', () => {
		pointer = null;
	}, { passive: true });

	gallery.addEventListener('pointermove', (event) => {
		if (event.pointerType !== 'mouse') return;
		pointer = { x: event.clientX, y: event.clientY };
		scheduleRefresh();
	});

	gallery.addEventListener('pointerleave', () => {
		pointer = null;
	});

	const aside = overlay.querySelector('.project-aside');
	const view = overlay.querySelector('.project-view');
	const closeLink = overlay.querySelector('[data-overlay-close]');

	// True when the point is on an actual character (not the empty part of a line or the gap between paragraphs).
	function isOverText(x, y) {
		let node;
		let offset;
		if (document.caretPositionFromPoint) {
			const position = document.caretPositionFromPoint(x, y);
			if (position) ({ offsetNode: node, offset } = position);
		} else if (document.caretRangeFromPoint) {
			const range = document.caretRangeFromPoint(x, y);
			if (range) ({ startContainer: node, startOffset: offset } = range);
		}
		if (!node || node.nodeType !== Node.TEXT_NODE) return false;
		const range = document.createRange();
		return [offset - 1, offset].some((index) => {
			if (index < 0 || index >= node.length) return false;
			range.setStart(node, index);
			range.setEnd(node, index + 1);
			return [...range.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
		});
	}

	// Clicking any blank space in the text column (anything but the text, links or the audio player) closes the overlay.
	overlay.addEventListener('click', (event) => {
		if (event.target === view || event.target === overlay) {
			closeLink.click();
			return;
		}
		// Blank space among the images (gaps, margins beside smaller images) closes too; images, arrows and links keep their own clicks.
		if (gallery.contains(event.target)) {
			if (!event.target.closest('img, button, a, audio, .audio-player')) closeLink.click();
			return;
		}
		if (!aside.contains(event.target) || event.target.closest('a, button, .audio-player')) return;
		if (!window.getSelection().isCollapsed) return;
		if (!isOverText(event.clientX, event.clientY)) closeLink.click();
	});

	// On desktop only the gallery scrolls, so wheel/trackpad scrolling over the text column moves the images.
	overlay.addEventListener('wheel', (event) => {
		if (getComputedStyle(gallery).overflowY !== 'auto' || gallery.contains(event.target)) return;
		if (aside.contains(event.target) && aside.scrollHeight > aside.clientHeight) return;
		event.preventDefault();
		gallery.scrollTop += event.deltaY;
	}, { passive: false });

	// Links like art.html#open-2 (from the home page) open that project's overlay on arrival.
	const deepLink = location.hash.match(/^#open-(\d+)$/);
	if (deepLink) {
		history.replaceState(null, '', location.pathname + location.search);
		const work = document.querySelectorAll('.work')[Number(deepLink[1]) - 1];
		const opener = work && work.querySelector('.work-view');
		if (opener) opener.click();
	}
})();

(() => {
	// Close-up: clicking an image in a project opens it full screen; arrows step through the project's images.
	const overlay = document.getElementById('project');
	if (!overlay) return;

	const FADE_MS = 200;
	const gallery = overlay.querySelector('.project-gallery');
	const box = document.createElement('div');
	box.className = 'lightbox';
	box.hidden = true;
	box.setAttribute('role', 'dialog');
	box.setAttribute('aria-modal', 'true');
	box.setAttribute('aria-label', 'Image close-up');
	box.innerHTML = '<div class="lightbox-bar"><span class="lightbox-count"></span><button type="button" class="lightbox-close">(Close)</button></div><img class="lightbox-image" alt=""><button type="button" class="lightbox-nav lightbox-prev" aria-label="Previous image">&larr;</button><button type="button" class="lightbox-nav lightbox-next" aria-label="Next image">&rarr;</button>';
	document.body.append(box);

	const image = box.querySelector('.lightbox-image');
	const count = box.querySelector('.lightbox-count');
	let images = [];
	let index = 0;
	let hideTimer;

	function show(i) {
		index = (i + images.length) % images.length;
		const source = images[index];
		image.src = source.currentSrc || source.src;
		image.alt = source.alt;
		count.textContent = `${index + 1} / ${images.length}`;
		box.classList.toggle('is-single', images.length < 2);
	}

	function open(target) {
		images = [...gallery.querySelectorAll('img')];
		show(images.indexOf(target));
		clearTimeout(hideTimer);
		box.hidden = false;
		requestAnimationFrame(() => box.classList.add('is-open'));
	}

	function close() {
		box.classList.remove('is-open');
		hideTimer = setTimeout(() => {
			box.hidden = true;
			image.removeAttribute('src');
		}, FADE_MS);
	}

	gallery.addEventListener('click', (event) => {
		const target = event.target.closest('img');
		if (target) open(target);
	});

	// Keep clicks inside the close-up from reaching the shared overlay handler (which would close the project).
	box.addEventListener('click', (event) => {
		event.stopPropagation();
		if (event.target.closest('.lightbox-prev')) show(index - 1);
		else if (event.target.closest('.lightbox-next')) show(index + 1);
		else close();
	});

	window.addEventListener('keydown', (event) => {
		if (box.hidden || !box.classList.contains('is-open')) return;
		if (event.key === 'Escape') close();
		else if (event.key === 'ArrowLeft') show(index - 1);
		else if (event.key === 'ArrowRight') show(index + 1);
		else return;
		event.preventDefault();
		event.stopImmediatePropagation();
	}, true);

	new MutationObserver(() => {
		if (!overlay.classList.contains('is-open') && !box.hidden) close();
	}).observe(overlay, { attributes: true, attributeFilter: ['class'] });
})();

(() => {
	// gap: extra letter space (in em) added around each glyph landed in that font.
	// lettersOnly: demo fonts that hide watermarks in punctuation/symbols, so only use them for A–Z.
	const FONTS = [
		{ family: '"Instrument Serif"', style: 'italic', gap: 0.04 },
		{ family: '"Instrument Serif"', gap: 0.03 },
		{ family: '"Space Mono"', gap: 0.02 },
		{ family: '"UnifrakturMaguntia"', gap: 0.05 },
		{ family: '"Gallery"', gap: 0.05, lettersOnly: true },
		{ family: '"Neu Murale"', gap: 0.06, lettersOnly: true },
		{ family: '"Perspect"', gap: 0.06, lettersOnly: true },
		{ family: '"Slibinas"', gap: 0.06, lettersOnly: true },
		{ family: '"Charcoal"', gap: 0.06, lettersOnly: true },
		{ family: '"Nighty"', gap: 0.06, lettersOnly: true },
		{ family: '"Throwupz"', gap: 0.08, lettersOnly: true },
	];
	const SYMBOL_SAFE_FONTS = FONTS.filter((font) => !font.lettersOnly);
	const fontsFor = (glyph) => (/^[A-Za-z]$/.test(glyph) ? FONTS : SYMBOL_SAFE_FONTS);
	const BASE_FONT = { family: '"Inter Tight"', gap: 0 };
	const FALLBACK_FAMILIES = '"Inter Tight", "Helvetica Neue", Helvetica, Arial, sans-serif';

	const LOOKALIKES = {
		a: 'ɑαаäå@', b: 'ƀɓþß6', c: 'ç¢ςćċ', d: 'ɗđďð∂', e: 'ɛ€ëèê3', f: 'ƒſʃ', g: 'ɡğǥ9', h: 'ɦħђĥ',
		i: 'ıíïì¡1', j: 'ʝĵј', k: 'ĸκķ', l: 'ł|ľℓ1', m: 'ɱʍṁ', n: 'ηñńňπ', o: 'øσöô0', p: 'ρþƥ',
		q: 'ɋʠ9', r: 'гɾřŗ', s: 'ʂšś$5', t: 'ţŧτ†7', u: 'µυüúû', v: 'νʋ√', w: 'ωŵẅ', x: '×χж',
		y: 'ýÿγ¥', z: 'žźƶ2',
		A: 'ΛÅÄ4∆', B: 'ßβ8Ƀ', C: 'ÇĆ¢©', D: 'ÐĎƉ', E: 'ÉËΣ€3', F: 'ƑŦ', G: 'ĞĢ6', H: 'ĦҢ#',
		I: 'ÍÏ|1', J: 'ĴЈ', K: 'ĶҜ', L: 'ŁĽ£', M: 'ΜṀ', N: 'ŃÑИ', O: 'ØÖΘ0', P: 'ÞƤ₽',
		Q: 'ǪΩ', R: 'ЯŘℝ', S: 'Š$§5', T: 'Ŧ†Ţ7', U: 'ÜÚŨ', V: '√ѴṼ', W: 'ŴШ', X: '×Ж',
		Y: 'Ÿ¥Ý', Z: 'ŽƵ2',
		'/': '⁄|\\',
	};

	const STEP_MS = 70;
	const STAGGER_MS = 55;
	const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	const pick = (list) => list[Math.floor(Math.random() * list.length)];
	const shuffle = (list) => {
		for (let i = list.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[list[i], list[j]] = [list[j], list[i]];
		}
		return list;
	};

	const MEASURE_PX = 100;
	const context = document.createElement('canvas').getContext('2d');
	const metricsCache = new Map();
	const loadAttempted = new Set();

	// Sizes a glyph's slot (in em) from its actual ink bounds, so landed glyphs never overlap neighbours.
	function measure(glyph, font) {
		const key = `${glyph}|${font.family}|${font.style || ''}`;
		if (metricsCache.has(key)) return metricsCache.get(key);

		context.font = `${font.style || 'normal'} 400 ${MEASURE_PX}px ${font.family}, ${FALLBACK_FAMILIES}`;
		const metrics = context.measureText(glyph);
		let result;
		if (font === BASE_FONT) {
			result = { width: metrics.width / MEASURE_PX, offset: 0 };
		} else {
			const left = Math.min(0, -metrics.actualBoundingBoxLeft);
			const right = Math.max(metrics.width, metrics.actualBoundingBoxRight);
			result = {
				width: (right - left) / MEASURE_PX + font.gap,
				offset: -left / MEASURE_PX + font.gap / 2,
			};
		}

		if (loadAttempted.has(key) || document.fonts.check(context.font, glyph)) {
			metricsCache.set(key, result);
		} else {
			loadAttempted.add(key);
			result.pending = document.fonts.load(context.font, glyph);
		}
		return result;
	}

	function setGlyph(letter, glyph, font) {
		const target = font || BASE_FONT;
		const { width, offset, pending } = measure(glyph, target);
		if (pending) {
			pending.then(() => {
				if (letter.node.textContent === glyph && letter.font === font) setGlyph(letter, glyph, font);
			});
		}
		letter.font = font;
		letter.node.textContent = glyph;
		letter.node.style.fontFamily = font ? `${font.family}, var(--font-base)` : '';
		letter.node.style.fontStyle = font && font.style ? font.style : '';
		letter.node.style.width = `${width}em`;
		letter.node.style.paddingLeft = `${offset}em`;
	}

	function animate(letters, toAlternate) {
		shuffle(letters.filter((letter) => letter.char.trim())).forEach((letter, n) => {
			letter.timers.forEach(clearTimeout);
			letter.timers = [];

			const start = reduceMotion ? 0 : n * STAGGER_MS + Math.random() * 80;
			const flickers = reduceMotion ? 0 : 2 + Math.floor(Math.random() * 3);
			const alternates = [...(LOOKALIKES[letter.char] || letter.char)];

			for (let k = 0; k < flickers; k++) {
				letter.timers.push(setTimeout(() => {
					const glyph = pick(alternates);
					setGlyph(letter, glyph, pick(fontsFor(glyph)));
				}, start + k * STEP_MS));
			}
			letter.timers.push(setTimeout(() => {
				setGlyph(letter, letter.char, toAlternate ? pick(fontsFor(letter.char)) : null);
			}, start + flickers * STEP_MS));
		});
	}

	document.querySelectorAll('[data-scramble]').forEach((element) => {
		const text = element.textContent.trim();
		element.setAttribute('aria-label', text);
		element.textContent = '';

		const letters = [...text].map((char) => {
			const node = document.createElement('span');
			node.className = 'scramble-char';
			node.setAttribute('aria-hidden', 'true');
			node.textContent = char;
			element.appendChild(node);
			return { node, char, timers: [] };
		});

		function reset() {
			letters.forEach((letter) => {
				letter.timers.forEach(clearTimeout);
				letter.timers = [];
				setGlyph(letter, letter.char, null);
			});
		}

		const overlay = element.closest('.overlay');
		if (overlay) {
			new MutationObserver(() => {
				if (overlay.hidden) reset();
			}).observe(overlay, { attributes: true, attributeFilter: ['hidden'] });
		}

		document.fonts.ready.then(reset);

		const enter = () => animate(letters, true);
		const leave = () => animate(letters, false);

		element.addEventListener('mouseenter', enter);
		element.addEventListener('focus', enter);
		element.addEventListener('mouseleave', leave);
		element.addEventListener('blur', leave);
	});

	document.fonts.ready.then(() => {
		FONTS.forEach((font) => document.fonts.load(`${font.style || 'normal'} 1em ${font.family}`, 'Aa'));
	});
})();

(() => {
	// Sections that aren't ready yet: clicking shows a brief "Coming Soon..." instead of navigating.
	const SHOW_MS = 1600;
	const FADE_MS = 300;
	const notice = document.createElement('div');
	notice.className = 'coming-soon';
	notice.hidden = true;
	notice.setAttribute('role', 'status');
	notice.innerHTML = '<p class="coming-soon-text">Coming Soon...</p>';
	document.body.append(notice);
	let showTimer;
	let hideTimer;

	function hide() {
		clearTimeout(showTimer);
		notice.classList.remove('is-visible');
		hideTimer = setTimeout(() => {
			notice.hidden = true;
		}, FADE_MS);
	}

	function show() {
		clearTimeout(showTimer);
		clearTimeout(hideTimer);
		notice.hidden = false;
		void notice.offsetWidth;
		notice.classList.add('is-visible');
		showTimer = setTimeout(hide, SHOW_MS);
	}

	document.addEventListener('click', (event) => {
		if (event.target.closest('[data-coming-soon]')) {
			event.preventDefault();
			show();
		} else if (!notice.hidden && notice.contains(event.target)) {
			event.stopPropagation();
			hide();
		}
	}, true);
})();

(() => {
	// Download links for files that may not be uploaded yet (data-check-file): if the file isn't there, clicking shows "Coming Soon..." instead of a broken download.
	document.querySelectorAll('a[data-check-file]').forEach(async (link) => {
		try {
			const response = await fetch(link.getAttribute('href'), { method: 'HEAD', cache: 'no-store' });
			if (!response.ok) link.setAttribute('data-coming-soon', '');
		} catch (error) {
			link.setAttribute('data-coming-soon', '');
		}
	});
})();

// Smooth image loading: list covers, the home strip and project images fade in once loaded instead of popping in,
// and a project's first images start downloading as soon as the pointer rests on it.
(() => {
	const root = document.documentElement;
	root.classList.add('img-fade');
	const markLoaded = (img) => img.classList.add('is-loaded');
	const check = (img) => {
		if (img.complete) markLoaded(img);
	};
	document.addEventListener('load', (event) => {
		if (event.target.tagName === 'IMG') markLoaded(event.target);
	}, true);
	document.addEventListener('error', (event) => {
		if (event.target.tagName === 'IMG') markLoaded(event.target);
	}, true);
	document.querySelectorAll('img').forEach(check);
	// Images added later (overlay, home strip) that were already cached.
	new MutationObserver((records) => {
		records.forEach((record) => record.addedNodes.forEach((node) => {
			if (node.nodeType !== 1) return;
			if (node.tagName === 'IMG') check(node);
			else node.querySelectorAll?.('img').forEach(check);
		}));
	}).observe(document.body, { childList: true, subtree: true });
	// Safety net: never leave an image hidden.
	window.addEventListener('load', () => setTimeout(() => {
		document.querySelectorAll('img:not(.is-loaded)').forEach((img) => {
			if (img.complete) markLoaded(img);
		});
	}, 300));

	const warmed = new WeakSet();
	function warm(work) {
		if (!work || warmed.has(work)) return;
		warmed.add(work);
		[...work.querySelectorAll('.work-image:not([data-thumb-only]) img')].slice(0, 4).forEach((img) => {
			const preload = new Image();
			preload.decoding = 'async';
			preload.src = img.getAttribute('src');
		});
	}
	document.addEventListener('pointerover', (event) => warm(event.target.closest?.('.work')));
	document.addEventListener('pointerdown', (event) => warm(event.target.closest?.('.work')));
	document.addEventListener('focusin', (event) => warm(event.target.closest?.('.work')));
})();
