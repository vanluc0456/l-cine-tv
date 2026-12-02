export interface TvMovieItem {
  id: string;
  slug: string;
  title: string;
  originTitle: string;
  posterUrl: string;
  thumbUrl: string;
  year: string;
  quality: string;
  lang: string;
  episodeCurrent: string;
  isLiveTv?: boolean;
  directStreamUrl?: string;
}

export interface TvEpisodeItem {
  name: string;
  slug: string;
  m3u8: string;
}

export interface TvServerGroup {
  serverName: string;
  episodes: TvEpisodeItem[];
}

export interface TvMovieDetail extends TvMovieItem {
  content: string;
  time: string;
  categories: string[];
  countries: string[];
  servers: TvServerGroup[];
}

export interface FilterChip {
  name: string;
  slug: string;
}

export const GENRE_CHIPS: FilterChip[] = [
  { name: 'Hành Động', slug: 'hanh-dong' },
  { name: 'Tình Cảm', slug: 'tinh-cam' },
  { name: 'Hài Hước', slug: 'hai-huoc' },
  { name: 'Cổ Trang', slug: 'co-trang' },
  { name: 'Viễn Tưởng', slug: 'vien-tuong' },
  { name: 'Kinh Dị', slug: 'kinh-di' },
  { name: 'Hình Sự', slug: 'hinh-su' },
  { name: 'Võ Thuật', slug: 'vo-thuat' },
  { name: 'Tâm Lý', slug: 'tam-ly' },
  { name: 'Phiêu Lưu', slug: 'phieu-luu' },
  { name: 'Chiến Tranh', slug: 'chien-tranh' },
  { name: 'Gia Đình', slug: 'gia-dinh' },
];

export const COUNTRY_CHIPS: FilterChip[] = [
  { name: 'Hàn Quốc', slug: 'han-quoc' },
  { name: 'Trung Quốc', slug: 'trung-quoc' },
  { name: 'Âu Mỹ', slug: 'au-my' },
  { name: 'Việt Nam', slug: 'viet-nam' },
  { name: 'Nhật Bản', slug: 'nhat-ban' },
  { name: 'Thái Lan', slug: 'thai-lan' },
  { name: 'Đài Loan', slug: 'dai-loan' },
  { name: 'Hồng Kông', slug: 'hong-kong' },
];

const API_ROOT = 'https://phimapi.com';
const DEFAULT_IMG_CDN = 'https://phimimg.com';

function resolveImg(raw?: string, cdn: string = DEFAULT_IMG_CDN): string {
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return `${cdn.replace(/\/+$/, '')}/${raw.replace(/^\/+/, '')}`;
}

function cleanHtml(raw?: string): string {
  if (!raw) return 'Chưa có mô tả chi tiết cho nội dung này.';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function mapRawItem(it: any, cdn: string = DEFAULT_IMG_CDN): TvMovieItem {
  const poster = resolveImg(it.poster_url, cdn);
  const thumb = resolveImg(it.thumb_url, cdn);
  return {
    id: String(it._id || it.slug || Math.random()),
    slug: String(it.slug || ''),
    title: String(it.name || 'Không rõ tên'),
    originTitle: String(it.origin_name || ''),
    posterUrl: poster || thumb,
    thumbUrl: thumb || poster,
    year: it.year ? String(it.year) : '',
    quality: String(it.quality || 'FHD'),
    lang: String(it.lang || 'Vietsub'),
    episodeCurrent: String(it.episode_current || ''),
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000): Promise<any> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export interface CatalogPageResult {
  items: TvMovieItem[];
  hasMore: boolean;
}

export async function fetchHomeCatalog(page = 1): Promise<CatalogPageResult> {
  const json = await fetchJsonWithTimeout(`${API_ROOT}/danh-sach/phim-moi-cap-nhat?page=${page}`);
  const rawItems = Array.isArray(json?.items) ? json.items : [];
  const totalPages = Number(json?.pagination?.totalPages || 0);
  return {
    items: rawItems.map((it: any) => mapRawItem(it, DEFAULT_IMG_CDN)),
    hasMore: totalPages > 0 ? page < totalPages : rawItems.length > 0,
  };
}

export async function fetchCategoryList(
  typeSlug: 'phim-le' | 'phim-bo' | 'hoat-hinh' | 'phim-thuyet-minh' | 'tv-shows',
  page = 1,
  limit = 20
): Promise<CatalogPageResult> {
  const json = await fetchJsonWithTimeout(`${API_ROOT}/v1/api/danh-sach/${typeSlug}?page=${page}&limit=${limit}`);
  const cdn = json?.data?.APP_DOMAIN_CDN_IMAGE || DEFAULT_IMG_CDN;
  const rawItems = Array.isArray(json?.data?.items) ? json.data.items : [];
  const totalPages = Number(json?.data?.params?.pagination?.totalPages || 0);
  return {
    items: rawItems.map((it: any) => mapRawItem(it, cdn)),
    hasMore: totalPages > 0 ? page < totalPages : rawItems.length >= limit,
  };
}

export async function fetchGenreMovies(genreSlug: string, page = 1, limit = 20): Promise<CatalogPageResult> {
  const json = await fetchJsonWithTimeout(`${API_ROOT}/v1/api/the-loai/${genreSlug}?page=${page}&limit=${limit}`);
  const cdn = json?.data?.APP_DOMAIN_CDN_IMAGE || DEFAULT_IMG_CDN;
  const rawItems = Array.isArray(json?.data?.items) ? json.data.items : [];
  const totalPages = Number(json?.data?.params?.pagination?.totalPages || 0);
  return {
    items: rawItems.map((it: any) => mapRawItem(it, cdn)),
    hasMore: totalPages > 0 ? page < totalPages : rawItems.length >= limit,
  };
}

export async function fetchCountryMovies(countrySlug: string, page = 1, limit = 20): Promise<CatalogPageResult> {
  const json = await fetchJsonWithTimeout(`${API_ROOT}/v1/api/quoc-gia/${countrySlug}?page=${page}&limit=${limit}`);
  const cdn = json?.data?.APP_DOMAIN_CDN_IMAGE || DEFAULT_IMG_CDN;
  const rawItems = Array.isArray(json?.data?.items) ? json.data.items : [];
  const totalPages = Number(json?.data?.params?.pagination?.totalPages || 0);
  return {
    items: rawItems.map((it: any) => mapRawItem(it, cdn)),
    hasMore: totalPages > 0 ? page < totalPages : rawItems.length >= limit,
  };
}

export async function searchCatalog(keyword: string, page = 1, limit = 20): Promise<CatalogPageResult> {
  const q = keyword.trim();
  if (!q) return { items: [], hasMore: false };
  const json = await fetchJsonWithTimeout(
    `${API_ROOT}/v1/api/tim-kiem?keyword=${encodeURIComponent(q)}&page=${page}&limit=${limit}`
  );
  const cdn = json?.data?.APP_DOMAIN_CDN_IMAGE || DEFAULT_IMG_CDN;
  const rawItems = Array.isArray(json?.data?.items) ? json.data.items : [];
  const totalPages = Number(json?.data?.params?.pagination?.totalPages || 0);
  return {
    items: rawItems.map((it: any) => mapRawItem(it, cdn)),
    hasMore: totalPages > 0 ? page < totalPages : rawItems.length >= limit,
  };
}

export async function fetchMovieDetailBySlug(slug: string, fallbackItem?: TvMovieItem): Promise<TvMovieDetail> {
  if (fallbackItem?.isLiveTv && fallbackItem.directStreamUrl) {
    return {
      ...fallbackItem,
      content: 'Kênh truyền hình trực tuyến phát sóng liên tục qua luồng HLS.',
      time: 'Trực tiếp',
      categories: ['Truyền hình'],
      countries: ['Việt Nam'],
      servers: [
        {
          serverName: 'Luồng Trực Tiếp',
          episodes: [{ name: 'Phát Trực Tiếp', slug: 'live', m3u8: fallbackItem.directStreamUrl }],
        },
      ],
    };
  }

  const json = await fetchJsonWithTimeout(`${API_ROOT}/phim/${slug}`, 10000);
  const m = json?.movie || {};
  const rawServers = Array.isArray(json?.episodes) ? json.episodes : [];

  const servers: TvServerGroup[] = rawServers
    .map((sv: any) => {
      const eps: TvEpisodeItem[] = (Array.isArray(sv?.server_data) ? sv.server_data : [])
        .filter((ep: any) => ep?.link_m3u8)
        .map((ep: any) => ({
          name: String(ep.name || ep.slug || 'Full'),
          slug: String(ep.slug || 'full'),
          m3u8: String(ep.link_m3u8),
        }));
      return {
        serverName: String(sv?.server_name || 'Server VIP'),
        episodes: eps,
      };
    })
    .filter((sv: TvServerGroup) => sv.episodes.length > 0);

  return {
    id: String(m._id || slug),
    slug: String(m.slug || slug),
    title: String(m.name || fallbackItem?.title || 'Không rõ tên'),
    originTitle: String(m.origin_name || fallbackItem?.originTitle || ''),
    posterUrl: resolveImg(m.poster_url) || fallbackItem?.posterUrl || '',
    thumbUrl: resolveImg(m.thumb_url) || fallbackItem?.thumbUrl || '',
    year: m.year ? String(m.year) : fallbackItem?.year || '',
    quality: String(m.quality || fallbackItem?.quality || 'FHD'),
    lang: String(m.lang || fallbackItem?.lang || 'Vietsub'),
    episodeCurrent: String(m.episode_current || fallbackItem?.episodeCurrent || ''),
    content: cleanHtml(m.content),
    time: String(m.time || ''),
    categories: Array.isArray(m.category) ? m.category.map((c: any) => String(c.name || '')).filter(Boolean) : [],
    countries: Array.isArray(m.country) ? m.country.map((c: any) => String(c.name || '')).filter(Boolean) : [],
    servers,
  };
}

function getChannelPriority(title: string): number {
  const t = title.toLowerCase();
  if (/^vtv\s*[1-9]/.test(t) || t.includes('vtv can tho')) return 1;
  if (/^htv\s*[1-9]|^htv\s*(the thao|sports|phim)/.test(t)) return 2;
  if (/^(thvl|hanoitv|hn1|hn2|qpvn|antv|an ninh|vtc)/.test(t)) return 3;
  if (/(hbo|cinemax|axn|cartoon|discovery|cinemaworld|box hits|asian food|cbeebies|da vinci)/.test(t)) return 4;
  if (/(laos|hmong|geb|abhp|brian tv)/.test(t)) return 9;
  return 5;
}

export async function fetchVietnamLiveTv(): Promise<TvMovieItem[]> {
  const playlists = [
    'https://iptv-org.github.io/iptv/countries/vn.m3u',
    'https://iptv-org.github.io/iptv/languages/vie.m3u',
  ];

  const results = await Promise.allSettled(
    playlists.map(async (url) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return '';
        return await res.text();
      } finally {
        clearTimeout(timer);
      }
    })
  );

  const channels: TvMovieItem[] = [];
  const seenUrl = new Set<string>();
  const seenName = new Set<string>();

  for (const r of results) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    const lines = r.value.split(/\r?\n/);

    for (let i = 0; i < lines.length && channels.length < 130; i++) {
      const line = lines[i]?.trim();
      if (!line || !line.startsWith('#EXTINF:')) continue;

      let nextIdx = i + 1;
      while (nextIdx < lines.length && (lines[nextIdx]?.trim().startsWith('#') || lines[nextIdx]?.trim() === '')) {
        nextIdx++;
      }
      const streamUrl = lines[nextIdx]?.trim();
      if (!streamUrl || !streamUrl.startsWith('http')) continue;
      if (seenUrl.has(streamUrl)) continue;

      const comma = line.lastIndexOf(',');
      const rawTitle = (comma >= 0 ? line.slice(comma + 1) : 'Kênh TV').trim();
      const title = rawTitle.replace(/\s*\[Geo-blocked\]/gi, '').replace(/\s*\[Not 24\/7\]/gi, '').trim();
      if (!title) continue;

      const norm = title.toLowerCase();
      if (seenName.has(norm)) continue;
      seenUrl.add(streamUrl);
      seenName.add(norm);

      const logoMatch = line.match(/tvg-logo="([^"]+)"/);
      const logo = logoMatch?.[1] || '';

      channels.push({
        id: `tv-${channels.length}`,
        slug: `tv-${channels.length}`,
        title,
        originTitle: 'Truyền hình Việt Nam trực tuyến',
        posterUrl: logo,
        thumbUrl: logo,
        year: 'LIVE',
        quality: streamUrl.includes('1080') || /1080p|hd/i.test(title) ? 'HD' : 'SD',
        lang: 'Trực tiếp',
        episodeCurrent: 'LIVE',
        isLiveTv: true,
        directStreamUrl: streamUrl,
      });
    }
  }

  channels.sort((a, b) => {
    const pa = getChannelPriority(a.title);
    const pb = getChannelPriority(b.title);
    if (pa !== pb) return pa - pb;
    return a.title.localeCompare(b.title);
  });

  return channels;
}
