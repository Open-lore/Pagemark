import DOMPurify from 'dompurify';

export function extractLegacyBackCover(description: string): {description: string; url?: string} {
  if (!description.includes('Quatrième de couverture')) {
    return {description};
  }

  const fragment = DOMPurify.sanitize(description, {RETURN_DOM_FRAGMENT: true});
  let url: string | undefined;
  for (const image of fragment.querySelectorAll('img[alt="Quatrième de couverture"]')) {
    const src = image.getAttribute('src');
    if (!src || !/^https:\/\/(?:cdn\d*\.|www\.)?booknode\.com\/book_cover\//i.test(src)) {
      continue;
    }

    url ??= src;
    const parent = image.parentElement;
    if (parent?.tagName === 'P' && parent.children.length === 1 && !parent.textContent?.trim()) {
      parent.remove();
    } else {
      image.remove();
    }
  }

  if (!url) {
    return {description};
  }
  const container = fragment.ownerDocument.createElement('div');
  container.append(fragment);
  return {description: container.innerHTML, url};
}
