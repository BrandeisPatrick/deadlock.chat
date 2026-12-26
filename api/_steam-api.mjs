const BASE_URL = 'https://api.steampowered.com';

export async function resolveVanityUrl(vanityUrl, apiKey) {
  const url = `${BASE_URL}/ISteamUser/ResolveVanityURL/v0001/?key=${apiKey}&vanityurl=${encodeURIComponent(vanityUrl)}`;
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Deadlock-Match-Analyzer/1.0' }
  });
  if (!response.ok) {
    throw new Error(`Steam Vanity API returned ${response.status}: ${response.statusText}`);
  }
  const data = await response.json();
  if (data.response.success !== 1) {
    return null;
  }
  return data.response.steamid;
}

/** Resolves a custom URL without an API key. Returns a SteamID64 or null. */
export async function resolveVanityPublic(vanityUrl) {
  const response = await fetch(`https://steamcommunity.com/id/${encodeURIComponent(vanityUrl)}?xml=1`, {
    headers: { 'User-Agent': 'Deadlock-Match-Analyzer/1.0' },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) {
    throw new Error(`Steam Community returned ${response.status}`);
  }
  return (await response.text()).match(/<steamID64>(\d{17})<\/steamID64>/)?.[1] ?? null;
}

export async function getPlayerSummaries(steamIds, apiKey) {
  const url = `${BASE_URL}/ISteamUser/GetPlayerSummaries/v0002/?key=${apiKey}&steamids=${steamIds}`;
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Deadlock-Match-Analyzer/1.0' }
  });
  if (!response.ok) {
    throw new Error(`Steam API returned ${response.status}: ${response.statusText}`);
  }
  const data = await response.json();
  if (data.response && Array.isArray(data.response.players)) {
    data.response.players.forEach(player => {
      if (player.steamid) {
        player.deadlockAccountId = calculateDeadlockAccountId(player.steamid);
      }
    });
  }
  return data;
}

export function calculateDeadlockAccountId(steamId) {
  return (BigInt(steamId) - BigInt('76561197960265728')).toString();
}
