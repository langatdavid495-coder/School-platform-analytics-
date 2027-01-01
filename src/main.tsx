import {createRoot} from 'react-dom/client';
import ownerLogoImg from './assets/owner-logo.jpg';
import App from './App.tsx';
import './index.css';

// Sync canonical and social share image URLs dynamically for GitHub Pages / custom domains
if (typeof window !== 'undefined') {
  try {
    const baseUrl = window.location.origin + window.location.pathname;
    const absoluteLogo = new URL(ownerLogoImg, window.location.href).href;

    const ensureMeta = (attr: 'property' | 'name', key: string, value: string) => {
      let tag = document.querySelector(`meta[${attr}="${key}"]`);
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attr, key);
        document.head.appendChild(tag);
      }
      tag.setAttribute('content', value);
    };

    ensureMeta('property', 'og:url', baseUrl);
    ensureMeta('property', 'og:image', absoluteLogo);
    ensureMeta('name', 'twitter:image', absoluteLogo);

    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', baseUrl);

    const ldScript = document.querySelector('script[type="application/ld+json"]');
    if (ldScript && ldScript.textContent) {
      const data = JSON.parse(ldScript.textContent);
      data.url = baseUrl;
      data.image = absoluteLogo;
      if (data.author && typeof data.author === 'object') {
        data.author.image = absoluteLogo;
      }
      ldScript.textContent = JSON.stringify(data);
    }
  } catch {
    // ignore DOM metadata sync errors
  }
}

createRoot(document.getElementById('root')!).render(<App />);

