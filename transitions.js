window.addEventListener('pagereveal', (event) => {
	if (!event.viewTransition || !event.viewTransition.types) return;

	const activation = window.navigation && window.navigation.activation;
	const isBackTraversal = Boolean(
		activation &&
		activation.navigationType === 'traverse' &&
		activation.from &&
		activation.entry.index < activation.from.index
	);

	if (document.documentElement.dataset.page === 'home' || isBackTraversal) {
		event.viewTransition.types.add('back');
	}
});
