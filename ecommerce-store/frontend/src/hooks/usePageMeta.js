import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { siteConfig } from '../data/siteConfig';

const setMetaByName = (name, content) => {
  if (!content) return;
  let tag = document.querySelector(`meta[name="${name}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute('name', name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
};

const setMetaByProperty = (property, content) => {
  if (!content) return;
  let tag = document.querySelector(`meta[property="${property}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute('property', property);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
};

// noindex: ask search engines not to list this page (for "not found" pages).
// pending: the page's data hasn't arrived yet, so leave <head> as it is. A product page
// served from its own static file already has the right title and data there.
export const usePageMeta = ({ title, description, image, schema, noindex = false, pending = false }) => {
  const location = useLocation();

  useEffect(() => {
    if (pending) return;
    const baseTitle = siteConfig.name;
    const fullTitle = title ? `${title} | ${baseTitle}` : baseTitle;
    document.title = fullTitle;

    if (description) {
      setMetaByName('description', description);
      setMetaByProperty('og:description', description);
      setMetaByName('twitter:description', description);
    }

    setMetaByProperty('og:title', fullTitle);
    setMetaByName('twitter:title', fullTitle);

    const shareImage = /^https?:\/\//i.test(image || '')
      ? image
      : `${siteConfig.siteUrl}${image || siteConfig.logo}`;
    setMetaByProperty('og:image', shareImage);
    setMetaByName('twitter:image', shareImage);

    const canonicalUrl = `${siteConfig.siteUrl}${location.pathname}`;
    let canonicalTag = document.querySelector('link[rel="canonical"]');
    if (!canonicalTag) {
      canonicalTag = document.createElement('link');
      canonicalTag.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalTag);
    }
    canonicalTag.setAttribute('href', canonicalUrl);
    setMetaByProperty('og:url', canonicalUrl);
  }, [title, description, image, location.pathname, pending]);

  useEffect(() => {
    let robots = document.querySelector('meta[name="robots"]');
    if (noindex) {
      if (!robots) {
        robots = document.createElement('meta');
        robots.setAttribute('name', 'robots');
        document.head.appendChild(robots);
      }
      robots.setAttribute('content', 'noindex');
    } else if (robots) {
      robots.remove();
    }
  }, [noindex]);

  useEffect(() => {
    if (pending) return;
    let script = document.querySelector('script[data-page-schema="true"]');

    if (schema) {
      if (!script) {
        script = document.createElement('script');
        script.type = 'application/ld+json';
        script.setAttribute('data-page-schema', 'true');
        document.head.appendChild(script);
      }
      script.text = JSON.stringify(schema);
    } else if (script) {
      script.remove();
    }
  }, [schema, pending]);
};
