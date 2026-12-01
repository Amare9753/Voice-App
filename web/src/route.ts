export type Route =
  | { name: 'home' }
  | { name: 'capture'; id: string }
  | { name: 'review'; id: string }
  | { name: 'vocabulary' }
  | { name: 'model' }
  | { name: 'protocols'; sessionId: string | null }
  | { name: 'protocol'; id: string; sessionId: string | null }
  | { name: 'templates' }
  | { name: 'template'; id: string }
  | { name: 'record'; sessionId: string | null }
  | { name: 'settings' }
  | { name: 'entry'; id: string; phase: 'review' | 'sign' }
  | { name: 'export'; id: string };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [name, id, link, sessionId] = parts;
  if ((name === 'capture' || name === 'review') && id) return { name, id };
  if (name === 'protocols') return { name, sessionId: id === 'for' && link ? link : null };
  if (name === 'protocol' && id) return { name, id, sessionId: link === 'for' && sessionId ? sessionId : null };
  if (name === 'templates') return { name };
  if (name === 'template' && id) return { name, id };
  if (name === 'record') return { name, sessionId: id ?? null };
  if (name === 'settings') return { name };
  if (name === 'entry' && id) return { name, id, phase: link === 'sign' ? 'sign' : 'review' };
  if (name === 'export' && id) return { name, id };
  if (name === 'vocabulary' || name === 'model') return { name };
  return { name: 'home' };
}

export function go(route: Route): void {
  let hash = '#/';
  if (route.name === 'capture' || route.name === 'review') hash = `#/${route.name}/${encodeURIComponent(route.id)}`;
  else if (route.name === 'vocabulary' || route.name === 'model' || route.name === 'templates' || route.name === 'settings') hash = `#/${route.name}`;
  else if (route.name === 'record') hash = route.sessionId ? `#/record/${encodeURIComponent(route.sessionId)}` : '#/record';
  else if (route.name === 'entry') hash = route.phase === 'sign' ? `#/entry/${encodeURIComponent(route.id)}/sign` : `#/entry/${encodeURIComponent(route.id)}`;
  else if (route.name === 'export') hash = `#/export/${encodeURIComponent(route.id)}`;
  else if (route.name === 'template') hash = `#/template/${encodeURIComponent(route.id)}`;
  else if (route.name === 'protocols') hash = route.sessionId ? `#/protocols/for/${encodeURIComponent(route.sessionId)}` : '#/protocols';
  else if (route.name === 'protocol') {
    hash = route.sessionId
      ? `#/protocol/${encodeURIComponent(route.id)}/for/${encodeURIComponent(route.sessionId)}`
      : `#/protocol/${encodeURIComponent(route.id)}`;
  }
  if (location.hash === hash) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.hash = hash;
}
