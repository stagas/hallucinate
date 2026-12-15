// Retire Club's root-scoped worker, including for installed PWAs returning later.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))

self.addEventListener('activate', event => {
  event.waitUntil(retireClub())
})

async function retireClub() {
  const names = await caches.keys()
  await Promise.all(names.filter(name => /^hallucinate-v\d+$/.test(name)).map(name => caches.delete(name)))
  const windows = await self.clients.matchAll({ type: 'window' })
  await self.registration.unregister()
  await Promise.allSettled(windows.map(client => {
    const url = new URL(client.url)
    url.search += (url.search ? '&' : '?') + '_clubUpgrade=1'
    return client.navigate(url.href)
  }))
}
