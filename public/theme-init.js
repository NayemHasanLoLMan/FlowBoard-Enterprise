try {
  if (localStorage.getItem('fb_theme_v2') === 'light') {
    document.documentElement.classList.remove('dark');
  }
} catch {
  // ignore storage access errors
}
