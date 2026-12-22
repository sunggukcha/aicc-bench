// Share the CV's GA4 property only on the published project page.
(() => {
  if (location.origin !== 'https://sunggukcha.github.io' ||
      !location.pathname.startsWith('/aicc-bench/')) return;

  const id = 'G-7VG8HLWH7D';
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', id);

  const tag = document.createElement('script');
  tag.async = true;
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
  document.head.appendChild(tag);
})();
