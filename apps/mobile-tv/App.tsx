import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  DeviceEventEmitter,
  FlatList,
  Keyboard,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image as ExpoImage } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import Video, { type VideoRef } from 'react-native-video';
import {
  COUNTRY_CHIPS,
  GENRE_CHIPS,
  fetchCategoryList,
  fetchCountryMovies,
  fetchGenreMovies,
  fetchHomeCatalog,
  fetchMovieDetailBySlug,
  fetchVietnamLiveTv,
  searchCatalog,
  type CatalogPageResult,
  type FilterChip,
  type TvMovieDetail,
  type TvMovieItem,
} from './src/tvCatalogApi';

type MenuKey =
  | 'home'
  | 'search'
  | 'phim-le'
  | 'phim-bo'
  | 'hoat-hinh'
  | 'thuyet-minh'
  | 'live-tv'
  | 'genre'
  | 'country'
  | 'settings';

interface MenuEntry {
  key: MenuKey;
  icon: string;
  label: string;
}

const MENU_ITEMS: MenuEntry[] = [
  { key: 'home', icon: '⌂', label: 'Trang chủ' },
  { key: 'search', icon: '🎤', label: 'Tìm & Giọng nói' },
  { key: 'phim-le', icon: '▶', label: 'Phim Lẻ' },
  { key: 'phim-bo', icon: '▤', label: 'Phim Bộ' },
  { key: 'hoat-hinh', icon: '★', label: 'Hoạt Hình' },
  { key: 'thuyet-minh', icon: '✦', label: 'Thuyết Minh' },
  { key: 'live-tv', icon: '📺', label: 'Truyền hình' },
  { key: 'genre', icon: '⊞', label: 'Thể loại' },
  { key: 'country', icon: '🌐', label: 'Quốc gia' },
  { key: 'settings', icon: '⚙', label: 'Cài đặt' },
];

const KEYBOARD_ROWS: string[][] = [
  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
  ['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T'],
  ['U', 'V', 'W', 'X', 'Y', 'Z', '0', '1', '2', '3'],
  ['4', '5', '6', '7', '8', '9', 'CÁCH', 'XÓA', 'XÓA HẾT', 'TÌM'],
];

const GRID_COLS = 5;
const EP_COLS = 8;
const ROW_HEIGHT = 203; // 193 card height + 10 row gap
const APP_VERSION = '1.4.7';
const APP_BUILD = 22;
const UPDATE_CHECK_URL = 'https://raw.githubusercontent.com/vanluc0456/l-cine-tv/main/version.json';

interface CachedSection {
  items: TvMovieItem[];
  hasMore: boolean;
  page: number;
  ts: number;
}

const sectionMemoryCache = new Map<string, CachedSection>();
const detailMemoryCache = new Map<string, TvMovieDetail>();

function getCacheKey(menuKey: MenuKey, genreI: number, countryI: number, queryStr: string): string {
  if (menuKey === 'genre') return `genre:${GENRE_CHIPS[genreI]?.slug ?? 'all'}`;
  if (menuKey === 'country') return `country:${COUNTRY_CHIPS[countryI]?.slug ?? 'all'}`;
  if (menuKey === 'search') return `search:${queryStr.trim().toLowerCase()}`;
  return menuKey;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

async function fetchMenuPage(
  menuKey: MenuKey,
  targetPage: number,
  genreI: number,
  countryI: number,
  queryStr: string,
  limitCount: number
): Promise<CatalogPageResult> {
  if (menuKey === 'home') {
    return fetchHomeCatalog(targetPage);
  }
  if (menuKey === 'phim-le' || menuKey === 'phim-bo' || menuKey === 'hoat-hinh' || menuKey === 'thuyet-minh') {
    const slugMap: Record<string, 'phim-le' | 'phim-bo' | 'hoat-hinh' | 'phim-thuyet-minh'> = {
      'phim-le': 'phim-le',
      'phim-bo': 'phim-bo',
      'hoat-hinh': 'hoat-hinh',
      'thuyet-minh': 'phim-thuyet-minh',
    };
    return fetchCategoryList(slugMap[menuKey], targetPage, limitCount);
  }
  if (menuKey === 'live-tv') {
    const channels = await fetchVietnamLiveTv();
    return { items: channels, hasMore: false };
  }
  if (menuKey === 'genre') {
    const g = GENRE_CHIPS[genreI] ?? GENRE_CHIPS[0];
    return fetchGenreMovies(g.slug, targetPage, limitCount);
  }
  if (menuKey === 'country') {
    const c = COUNTRY_CHIPS[countryI] ?? COUNTRY_CHIPS[0];
    return fetchCountryMovies(c.slug, targetPage, limitCount);
  }
  if (menuKey === 'search') {
    return searchCatalog(queryStr, targetPage, limitCount);
  }
  return { items: [], hasMore: false };
}

// ============================================================================
// MEMOIZED COMPONENTS (Only re-render the 2 cards whose focus changed!)
// ============================================================================
interface MovieCardProps {
  item: TvMovieItem;
  index: number;
  isFocused: boolean;
  onSelect: (index: number, item: TvMovieItem) => void;
}

const MovieCard = memo(
  function MovieCard({ item, index, isFocused, onSelect }: MovieCardProps) {
    return (
      <Pressable
        accessible={false}
        focusable={false}
        onPress={() => onSelect(index, item)}
        style={[styles.movieCard, isFocused && styles.movieCardFocused]}
      >
        <View style={styles.posterBox}>
          {item.posterUrl ? (
            <ExpoImage
              source={{ uri: item.posterUrl }}
              style={styles.posterImg}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={item.id}
              transition={0}
            />
          ) : (
            <View style={[styles.posterImg, styles.posterPlaceholder]}>
              <Text style={styles.placeholderLogo}>TV</Text>
            </View>
          )}
          <View style={styles.cardTopBadges}>
            <Text style={styles.cardQualityBadge}>{item.quality}</Text>
            {item.episodeCurrent ? (
              <Text numberOfLines={1} style={styles.cardEpBadge}>
                {item.episodeCurrent}
              </Text>
            ) : null}
          </View>
        </View>
        <View style={styles.cardBody}>
          <Text numberOfLines={1} style={[styles.cardTitle, isFocused && styles.cardTitleFocused]}>
            {item.title}
          </Text>
          <Text numberOfLines={1} style={styles.cardSub}>
            {item.year ? `${item.year} • ` : ''}
            {item.lang}
          </Text>
        </View>
      </Pressable>
    );
  },
  (prev, next) =>
    prev.isFocused === next.isFocused && prev.item.id === next.item.id && prev.index === next.index
);

interface SidebarProps {
  activeMenuIdx: number;
  sidebarCursor: number;
  inSidebar: boolean;
  onSelectMenu: (idx: number) => void;
}

const Sidebar = memo(function Sidebar({ activeMenuIdx, sidebarCursor, inSidebar, onSelectMenu }: SidebarProps) {
  return (
    <View style={styles.sidebar}>
      <View style={styles.brandHeader}>
        <View style={styles.logoBadge}>
          <Text style={styles.logoBadgeL}>L</Text>
          <Text style={styles.logoBadgePlay}>▶</Text>
        </View>
        <View style={styles.brandTextWrap}>
          <Text style={styles.brandTitle}>
            <Text style={styles.brandL}>L </Text>
            <Text style={styles.brandCine}>Cine</Text>
          </Text>
          <Text style={styles.brandSub}>ANDROID TV</Text>
          <Text style={styles.brandAuthor}>design by Văn Lực</Text>
        </View>
      </View>

      <View style={styles.menuList}>
        {MENU_ITEMS.map((m, idx) => {
          const isActive = idx === activeMenuIdx;
          const isFocused = inSidebar && idx === sidebarCursor;
          return (
            <Pressable
              key={m.key}
              accessible={false}
              focusable={false}
              onPress={() => onSelectMenu(idx)}
              style={[
                styles.menuItem,
                isActive && styles.menuItemActive,
                isFocused && styles.menuItemFocused,
              ]}
            >
              <View style={[styles.menuIndicator, (isActive || isFocused) && styles.menuIndicatorActive]} />
              <Text style={[styles.menuIcon, (isActive || isFocused) && styles.menuTextActive]}>{m.icon}</Text>
              <Text numberOfLines={1} style={[styles.menuLabel, (isActive || isFocused) && styles.menuTextActive]}>
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
});

export default function App() {
  // Navigation & screen state
  const [screen, setScreen] = useState<'browse' | 'detail' | 'player'>('browse');
  const [activeMenuIdx, setActiveMenuIdx] = useState<number>(0);
  const [sidebarCursor, setSidebarCursor] = useState<number>(0);
  const [browseZone, setBrowseZone] = useState<'sidebar' | 'voiceBtn' | 'top' | 'grid' | 'settings'>('sidebar');

  // Catalog state (infinite scroll)
  const [items, setItems] = useState<TvMovieItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [gridIndex, setGridIndex] = useState<number>(0);

  // Genre / Country chips & Search / Voice input
  const [chipIndex, setChipIndex] = useState<number>(0);
  const [selectedGenreIdx, setSelectedGenreIdx] = useState<number>(0);
  const [selectedCountryIdx, setSelectedCountryIdx] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [kbRow, setKbRow] = useState<number>(0);
  const [kbCol, setKbCol] = useState<number>(0);
  const [voiceInputOpen, setVoiceInputOpen] = useState<boolean>(false);

  // Settings & Update state
  const [lowRamMode, setLowRamMode] = useState<boolean>(true);
  const [settingsIdx, setSettingsIdx] = useState<number>(0);
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [updateStatus, setUpdateStatus] = useState<string>(`Phiên bản hiện tại: v${APP_VERSION} (Build ${APP_BUILD})`);
  const [updateApkUrl, setUpdateApkUrl] = useState<string>('');

  // Detail state
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detail, setDetail] = useState<TvMovieDetail | null>(null);
  const [detailZone, setDetailZone] = useState<'actions' | 'servers' | 'episodes'>('actions');
  const [detailActionIdx, setDetailActionIdx] = useState<number>(0);
  const [serverIdx, setServerIdx] = useState<number>(0);
  const [episodeCursor, setEpisodeCursor] = useState<number>(0);

  // Player state
  const [playingEpIdx, setPlayingEpIdx] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [playerBuffering, setPlayerBuffering] = useState<boolean>(true);
  const [playerError, setPlayerError] = useState<string>('');
  const [osdVisible, setOsdVisible] = useState<boolean>(true);

  const flatListRef = useRef<FlatList<TvMovieItem>>(null);
  const epScrollRef = useRef<ScrollView>(null);
  const playerRef = useRef<VideoRef>(null);
  const voiceInputRef = useRef<TextInput>(null);
  const osdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastKeyTimeRef = useRef<number>(0);
  const reqIdRef = useRef<number>(0);

  const activeMenu = MENU_ITEMS[activeMenuIdx]?.key ?? 'home';

  const resetOsdTimer = useCallback(() => {
    setOsdVisible(true);
    if (osdTimerRef.current) clearTimeout(osdTimerRef.current);
    osdTimerRef.current = setTimeout(() => {
      setOsdVisible(false);
    }, 4500);
  }, []);

  useEffect(() => {
    AsyncStorage.getItem('lcine_low_ram')
      .then((v) => {
        if (v !== null) setLowRamMode(v === '1');
      })
      .catch(() => {});
  }, []);

  const loadSectionInitial = useCallback(
    async (menuKey: MenuKey, genreI: number, countryI: number, queryStr: string, forceRefresh = false) => {
      const reqId = ++reqIdRef.current;
      setLoadingMore(false);

      if (menuKey === 'settings') {
        setLoading(false);
        setHasMore(false);
        setErrorMsg('');
        return;
      }
      if (menuKey === 'search' && !queryStr.trim()) {
        setItems([]);
        setLoading(false);
        setHasMore(false);
        setErrorMsg('');
        return;
      }

      const cacheKey = getCacheKey(menuKey, genreI, countryI, queryStr);
      const memHit = !forceRefresh ? sectionMemoryCache.get(cacheKey) : undefined;
      let hadDiskCache = false;

      setErrorMsg('');
      setGridIndex(0);

      // 1. Instant 0ms render from in-memory cache
      if (memHit && memHit.items.length > 0) {
        setItems(memHit.items);
        setHasMore(memHit.hasMore);
        setPage(memHit.page);
        setLoading(false);
        // If cache is younger than 5 minutes, skip network completely
        if (Date.now() - memHit.ts < 300000) return;
      } else {
        // 2. Try persistent AsyncStorage cache (~30ms) so cold start shows movies immediately
        if (!forceRefresh && menuKey !== 'search') {
          try {
            const rawDisk = await AsyncStorage.getItem(`lcine_sec_${cacheKey}`);
            if (reqId !== reqIdRef.current) return;
            if (rawDisk) {
              const parsed = JSON.parse(rawDisk) as CachedSection;
              if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
                sectionMemoryCache.set(cacheKey, parsed);
                setItems(parsed.items);
                setHasMore(parsed.hasMore);
                setPage(1);
                setLoading(false);
                hadDiskCache = true;
              }
            }
          } catch {}
        }
        if (!hadDiskCache) {
          setLoading(true);
        }
      }

      // 3. Fetch fresh data from network (silently if cached UI is already visible)
      try {
        const limitCount = lowRamMode ? 20 : 30;
        const res = await fetchMenuPage(menuKey, 1, genreI, countryI, queryStr, limitCount);
        if (reqId !== reqIdRef.current) return;

        const fresh: CachedSection = {
          items: res.items,
          hasMore: res.hasMore,
          page: 1,
          ts: Date.now(),
        };
        sectionMemoryCache.set(cacheKey, fresh);
        if (menuKey !== 'search' && res.items.length > 0) {
          AsyncStorage.setItem(`lcine_sec_${cacheKey}`, JSON.stringify(fresh)).catch(() => {});
        }

        setItems(res.items);
        setHasMore(res.hasMore);
        setPage(1);
        if (res.items.length === 0) {
          setErrorMsg('Không tìm thấy nội dung phù hợp.');
        }
      } catch {
        if (reqId !== reqIdRef.current) return;
        if (!memHit?.items.length && !hadDiskCache) {
          setErrorMsg('Mạng phản hồi chậm. Bấm OK để thử tải lại.');
        }
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    },
    [lowRamMode]
  );

  const loadMoreItems = useCallback(
    async (
      menuKey: MenuKey,
      currentPage: number,
      genreI: number,
      countryI: number,
      queryStr: string,
      alreadyHasMore: boolean,
      isLoadingNow: boolean,
      isLoadingMoreNow: boolean
    ) => {
      if (!alreadyHasMore || isLoadingNow || isLoadingMoreNow || menuKey === 'settings' || menuKey === 'live-tv') {
        return;
      }
      if (menuKey === 'search' && !queryStr.trim()) return;

      const reqId = reqIdRef.current;
      const nextPage = currentPage + 1;
      setLoadingMore(true);

      try {
        const limitCount = lowRamMode ? 20 : 30;
        const res = await fetchMenuPage(menuKey, nextPage, genreI, countryI, queryStr, limitCount);
        if (reqId !== reqIdRef.current) return;

        const cacheKey = getCacheKey(menuKey, genreI, countryI, queryStr);
        setItems((prev) => {
          const seen = new Set(prev.map((x) => x.slug || x.id));
          const uniqueNew = res.items.filter((x) => {
            const key = x.slug || x.id;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          const merged = uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
          sectionMemoryCache.set(cacheKey, {
            items: merged,
            hasMore: res.hasMore && res.items.length > 0,
            page: nextPage,
            ts: Date.now(),
          });
          return merged;
        });
        setPage(nextPage);
        setHasMore(res.hasMore && res.items.length > 0);
      } catch {
        // Keep loaded items on transient error
      } finally {
        if (reqId === reqIdRef.current) setLoadingMore(false);
      }
    },
    [lowRamMode]
  );

  const firstMountRef = useRef(true);
  useEffect(() => {
    if (firstMountRef.current || activeMenu === 'settings' || activeMenu === 'search') {
      firstMountRef.current = false;
      loadSectionInitial(activeMenu, selectedGenreIdx, selectedCountryIdx, searchQuery);
      return;
    }
    const timer = setTimeout(() => {
      loadSectionInitial(activeMenu, selectedGenreIdx, selectedCountryIdx, searchQuery);
    }, 100);
    return () => clearTimeout(timer);
  }, [activeMenu, selectedGenreIdx, selectedCountryIdx]);

  // Background prefetcher: warms up main categories so switching tabs is 0ms instant
  useEffect(() => {
    let cancelled = false;
    const warmUp = async () => {
      // Load local 114 TV channels immediately into memory cache
      const bgMenus: MenuKey[] = ['live-tv', 'phim-le', 'phim-bo', 'hoat-hinh'];
      for (let i = 0; i < bgMenus.length; i++) {
        const mk = bgMenus[i];
        await new Promise((r) => setTimeout(r, i === 0 ? 300 : i === 1 ? 3500 : 1500));
        if (cancelled) return;
        const cKey = getCacheKey(mk, 0, 0, '');
        if (sectionMemoryCache.has(cKey)) continue;
        try {
          const res = await fetchMenuPage(mk, 1, 0, 0, '', lowRamMode ? 20 : 30);
          if (cancelled || res.items.length === 0) continue;
          const entry: CachedSection = { items: res.items, hasMore: res.hasMore, page: 1, ts: Date.now() };
          sectionMemoryCache.set(cKey, entry);
          AsyncStorage.setItem(`lcine_sec_${cKey}`, JSON.stringify(entry)).catch(() => {});
        } catch {}
      }
    };
    warmUp();
    return () => {
      cancelled = true;
    };
  }, [lowRamMode]);

  const checkForAppUpdate = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateStatus('Đang kiểm tra phiên bản mới từ GitHub...');
    setStatusNotice('');
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${UPDATE_CHECK_URL}?t=${Date.now()}`, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        setUpdateStatus(`Không kiểm tra được bản cập nhật (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as {
        versionCode?: number;
        versionName?: string;
        apkUrl?: string;
        changelog?: string;
      };
      const remoteCode = Number(data?.versionCode || 0);
      if (remoteCode > APP_BUILD && data?.apkUrl) {
        setUpdateApkUrl(String(data.apkUrl));
        setUpdateStatus(
          `Có bản mới v${data.versionName || remoteCode}: ${data.changelog || 'Bấm OK để tải cài đặt.'}`
        );
        setStatusNotice(`Phát hiện phiên bản mới v${data.versionName || remoteCode}! Bấm OK để tải APK.`);
      } else {
        setUpdateApkUrl('');
        setUpdateStatus(`Bạn đang dùng phiên bản mới nhất: L Cine TV v${APP_VERSION} (Build ${APP_BUILD})`);
        setStatusNotice('✓ Ứng dụng đã được cập nhật bản mới nhất từ GitHub.');
      }
    } catch {
      setUpdateStatus('Lỗi kết nối mạng. Vui lòng kiểm tra Wi-Fi và thử lại.');
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate]);

  const openVoiceSearch = useCallback(() => {
    setActiveMenuIdx(1);
    setSidebarCursor(1);
    setVoiceInputOpen(true);
    setBrowseZone('top');
    setTimeout(() => {
      voiceInputRef.current?.focus();
    }, 180);
  }, []);

  const closeVoiceSearchAndSearch = useCallback(
    (finalText?: string) => {
      const q = (finalText !== undefined ? finalText : searchQuery).trim();
      setVoiceInputOpen(false);
      Keyboard.dismiss();
      if (q) {
        loadSectionInitial('search', selectedGenreIdx, selectedCountryIdx, q);
        setBrowseZone('grid');
      } else {
        setBrowseZone('top');
      }
    },
    [loadSectionInitial, searchQuery, selectedCountryIdx, selectedGenreIdx]
  );

  const openMovieDetail = useCallback(async (item: TvMovieItem) => {
    // Kênh truyền hình trực tiếp: bỏ qua màn hình chi tiết, phát ngay lập tức
    if (item.isLiveTv && item.directStreamUrl) {
      const liveDetail: TvMovieDetail = {
        ...item,
        content: 'Kênh truyền hình trực tuyến phát sóng liên tục qua luồng HLS.',
        time: 'LIVE',
        categories: ['Truyền hình'],
        countries: ['Việt Nam'],
        servers: [
          {
            serverName: 'Trực tiếp',
            episodes: [{ name: 'Phát Trực Tiếp', slug: 'live', m3u8: item.directStreamUrl }],
          },
        ],
      };
      setDetail(liveDetail);
      setDetailLoading(false);
      setServerIdx(0);
      setPlayingEpIdx(0);
      setPaused(false);
      setCurrentTime(0);
      setDuration(0);
      setPlayerBuffering(true);
      setPlayerError('');
      setScreen('player');
      resetOsdTimer();
      return;
    }

    setScreen('detail');
    const cached = detailMemoryCache.get(item.slug);
    if (cached) {
      setDetail(cached);
      setDetailLoading(false);
      setDetailZone('actions');
      setDetailActionIdx(0);
      setServerIdx(0);
      setEpisodeCursor(0);
      return;
    }
    setDetailLoading(true);
    setDetail(null);
    setDetailZone('actions');
    setDetailActionIdx(0);
    setServerIdx(0);
    setEpisodeCursor(0);
    try {
      const d = await fetchMovieDetailBySlug(item.slug, item);
      detailMemoryCache.set(item.slug, d);
      setDetail(d);
    } catch {
      setDetail({
        ...item,
        content: 'Không tải được chi tiết tập phim. Vui lòng kiểm tra kết nối mạng và thử lại.',
        time: '',
        categories: [],
        countries: [],
        servers: [],
      });
    } finally {
      setDetailLoading(false);
    }
  }, [resetOsdTimer]);

  // Focus Prefetch: khi remote dừng ở 1 phim > 300ms, tải ngầm trước chi tiết phim vào RAM
  useEffect(() => {
    if (screen !== 'browse' || browseZone !== 'grid' || items.length === 0) return;
    const item = items[Math.min(gridIndex, items.length - 1)];
    if (!item || item.isLiveTv || !item.slug || detailMemoryCache.has(item.slug)) return;
    const timer = setTimeout(() => {
      fetchMovieDetailBySlug(item.slug, item)
        .then((d) => detailMemoryCache.set(item.slug, d))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [screen, browseZone, items, gridIndex]);

  const startPlayback = useCallback(
    (sIdx: number, epIdx: number) => {
      if (!detail) return;
      const sv = detail.servers[sIdx];
      const ep = sv?.episodes[epIdx];
      if (!ep?.m3u8) return;
      setServerIdx(sIdx);
      setPlayingEpIdx(epIdx);
      setPaused(false);
      setCurrentTime(0);
      setDuration(0);
      setPlayerBuffering(true);
      setPlayerError('');
      setScreen('player');
      resetOsdTimer();
    },
    [detail, resetOsdTimer]
  );

  const scrollGridToIndex = useCallback((idx: number) => {
    const row = Math.floor(idx / GRID_COLS);
    const offset = Math.max(0, row * ROW_HEIGHT - 16);
    flatListRef.current?.scrollToOffset({ offset, animated: false });
  }, []);

  const scrollEpisodesToIndex = useCallback((idx: number) => {
    const row = Math.floor(idx / EP_COLS);
    const targetY = Math.max(0, row * 44 - 30);
    epScrollRef.current?.scrollTo({ y: targetY, animated: false });
  }, []);

  const triggerKeyboardKey = useCallback(
    (keyLabel: string) => {
      if (keyLabel === 'CÁCH') {
        setSearchQuery((prev) => `${prev} `);
      } else if (keyLabel === 'XÓA') {
        setSearchQuery((prev) => prev.slice(0, -1));
      } else if (keyLabel === 'XÓA HẾT') {
        setSearchQuery('');
        setItems([]);
        setHasMore(false);
      } else if (keyLabel === 'TÌM') {
        loadSectionInitial('search', selectedGenreIdx, selectedCountryIdx, searchQuery);
      } else {
        const nextQ = `${searchQuery}${keyLabel.toLowerCase()}`;
        setSearchQuery(nextQ);
        if (nextQ.trim().length >= 2) {
          loadSectionInitial('search', selectedGenreIdx, selectedCountryIdx, nextQ);
        }
      }
    },
    [loadSectionInitial, searchQuery, selectedCountryIdx, selectedGenreIdx]
  );

  const handleSelectSidebar = useCallback((idx: number) => {
    setSidebarCursor(idx);
    setActiveMenuIdx(idx);
  }, []);

  const handleSelectCard = useCallback(
    (idx: number, item: TvMovieItem) => {
      setGridIndex(idx);
      openMovieDetail(item);
    },
    [openMovieDetail]
  );

  const stateRef = useRef({
    screen,
    activeMenu,
    activeMenuIdx,
    sidebarCursor,
    browseZone,
    items,
    loading,
    loadingMore,
    hasMore,
    page,
    gridIndex,
    chipIndex,
    selectedGenreIdx,
    selectedCountryIdx,
    searchQuery,
    kbRow,
    kbCol,
    voiceInputOpen,
    lowRamMode,
    settingsIdx,
    detail,
    detailLoading,
    detailZone,
    detailActionIdx,
    serverIdx,
    episodeCursor,
    playingEpIdx,
    paused,
    currentTime,
    duration,
  });

  stateRef.current = {
    screen,
    activeMenu,
    activeMenuIdx,
    sidebarCursor,
    browseZone,
    items,
    loading,
    loadingMore,
    hasMore,
    page,
    gridIndex,
    chipIndex,
    selectedGenreIdx,
    selectedCountryIdx,
    searchQuery,
    kbRow,
    kbCol,
    voiceInputOpen,
    lowRamMode,
    settingsIdx,
    detail,
    detailLoading,
    detailZone,
    detailActionIdx,
    serverIdx,
    episodeCursor,
    playingEpIdx,
    paused,
    currentTime,
    duration,
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const s = stateRef.current;
      if (s.voiceInputOpen) {
        closeVoiceSearchAndSearch(s.searchQuery);
        return true;
      }
      if (s.screen === 'player') {
        setScreen(s.detail?.isLiveTv ? 'browse' : 'detail');
        return true;
      }
      if (s.screen === 'detail') {
        setScreen('browse');
        return true;
      }
      if (s.browseZone !== 'sidebar') {
        setBrowseZone('sidebar');
        setSidebarCursor(s.activeMenuIdx);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [closeVoiceSearchAndSearch]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('onHWKeyEvent', (evt: { eventType?: string; eventKeyAction?: number }) => {
      if (!evt || !evt.eventType) return;
      if (typeof evt.eventKeyAction === 'number' && evt.eventKeyAction !== 0) return;

      const s = stateRef.current;
      if (s.voiceInputOpen) return;

      const now = Date.now();
      if (now - lastKeyTimeRef.current < 35) return;
      lastKeyTimeRef.current = now;

      const key = evt.eventType;

      // ================= PLAYER SCREEN =================
      if (s.screen === 'player') {
        resetOsdTimer();
        if (key === 'select' || key === 'playPause') {
          setPaused((p) => !p);
        } else if (key === 'right' || key === 'fastForward') {
          const target = Math.min(s.duration || s.currentTime + 15, s.currentTime + 15);
          playerRef.current?.seek(target);
          setCurrentTime(target);
        } else if (key === 'left' || key === 'rewind') {
          const target = Math.max(0, s.currentTime - 15);
          playerRef.current?.seek(target);
          setCurrentTime(target);
        } else if (key === 'up' || key === 'next') {
          const eps = s.detail?.servers[s.serverIdx]?.episodes ?? [];
          if (s.playingEpIdx + 1 < eps.length) {
            startPlayback(s.serverIdx, s.playingEpIdx + 1);
          }
        } else if (key === 'down' || key === 'previous') {
          if (s.playingEpIdx > 0) {
            startPlayback(s.serverIdx, s.playingEpIdx - 1);
          }
        }
        return;
      }

      // ================= DETAIL SCREEN =================
      if (s.screen === 'detail') {
        if (s.detailLoading || !s.detail) {
          if (key === 'select' || key === 'left') setScreen('browse');
          return;
        }
        const svList = s.detail.servers;
        const epList = svList[s.serverIdx]?.episodes ?? [];

        if (s.detailZone === 'actions') {
          if (key === 'right') setDetailActionIdx(1);
          else if (key === 'left') setDetailActionIdx(0);
          else if (key === 'down') {
            if (svList.length > 1) setDetailZone('servers');
            else if (epList.length > 0) setDetailZone('episodes');
          } else if (key === 'select') {
            if (s.detailActionIdx === 0) {
              if (epList.length > 0) startPlayback(s.serverIdx, 0);
            } else {
              setScreen('browse');
            }
          }
        } else if (s.detailZone === 'servers') {
          if (key === 'left') setServerIdx(Math.max(0, s.serverIdx - 1));
          else if (key === 'right') setServerIdx(Math.min(svList.length - 1, s.serverIdx + 1));
          else if (key === 'up') setDetailZone('actions');
          else if (key === 'down' && epList.length > 0) {
            setEpisodeCursor(0);
            setDetailZone('episodes');
          } else if (key === 'select') {
            setEpisodeCursor(0);
            if (epList.length > 0) setDetailZone('episodes');
          }
        } else if (s.detailZone === 'episodes') {
          if (key === 'left') {
            const next = Math.max(0, s.episodeCursor - 1);
            setEpisodeCursor(next);
            scrollEpisodesToIndex(next);
          } else if (key === 'right') {
            const next = Math.min(epList.length - 1, s.episodeCursor + 1);
            setEpisodeCursor(next);
            scrollEpisodesToIndex(next);
          } else if (key === 'up') {
            if (s.episodeCursor >= EP_COLS) {
              const next = s.episodeCursor - EP_COLS;
              setEpisodeCursor(next);
              scrollEpisodesToIndex(next);
            } else if (svList.length > 1) {
              setDetailZone('servers');
            } else {
              setDetailZone('actions');
            }
          } else if (key === 'down') {
            if (s.episodeCursor + EP_COLS < epList.length) {
              const next = s.episodeCursor + EP_COLS;
              setEpisodeCursor(next);
              scrollEpisodesToIndex(next);
            }
          } else if (key === 'select') {
            startPlayback(s.serverIdx, s.episodeCursor);
          }
        }
        return;
      }

      // ================= BROWSE SCREEN =================
      if (s.browseZone === 'sidebar') {
        if (key === 'up') {
          const next = Math.max(0, s.sidebarCursor - 1);
          setSidebarCursor(next);
          setActiveMenuIdx(next);
        } else if (key === 'down') {
          const next = Math.min(MENU_ITEMS.length - 1, s.sidebarCursor + 1);
          setSidebarCursor(next);
          setActiveMenuIdx(next);
        } else if (key === 'select') {
          const chosenKey = MENU_ITEMS[s.sidebarCursor].key;
          setActiveMenuIdx(s.sidebarCursor);

          if (chosenKey === 'settings') {
            setBrowseZone('settings');
          } else if (chosenKey === 'search') {
            openVoiceSearch();
          } else if (chosenKey === 'genre' || chosenKey === 'country') {
            setChipIndex(0);
            setBrowseZone('top');
          } else {
            setBrowseZone('grid');
          }
        } else if (key === 'right') {
          if (s.activeMenu === 'settings') {
            setBrowseZone('settings');
          } else if (s.activeMenu === 'search') {
            setBrowseZone('voiceBtn');
          } else if (s.activeMenu === 'genre' || s.activeMenu === 'country') {
            setBrowseZone('top');
          } else if (s.items.length > 0) {
            setBrowseZone('grid');
          } else {
            setBrowseZone('voiceBtn');
          }
        }
        return;
      }

      if (s.browseZone === 'voiceBtn') {
        if (key === 'left') {
          setBrowseZone('sidebar');
          setSidebarCursor(s.activeMenuIdx);
        } else if (key === 'down') {
          if (s.activeMenu === 'search' || s.activeMenu === 'genre' || s.activeMenu === 'country') {
            setBrowseZone('top');
          } else if (s.items.length > 0) {
            setBrowseZone('grid');
          }
        } else if (key === 'select') {
          openVoiceSearch();
        }
        return;
      }

      if (s.browseZone === 'settings') {
        if (key === 'left') {
          setBrowseZone('sidebar');
          setSidebarCursor(s.activeMenuIdx);
        } else if (key === 'up') {
          setSettingsIdx(Math.max(0, s.settingsIdx - 1));
        } else if (key === 'down') {
          setSettingsIdx(Math.min(2, s.settingsIdx + 1));
        } else if (key === 'select') {
          if (s.settingsIdx === 0) {
            const nextVal = !s.lowRamMode;
            setLowRamMode(nextVal);
            AsyncStorage.setItem('lcine_low_ram', nextVal ? '1' : '0').catch(() => {});
            setStatusNotice(nextVal ? 'Đã bật Chế độ tối ưu RAM (20 phim/đợt).' : 'Đã chuyển sang tải 30 phim/đợt.');
          } else if (s.settingsIdx === 1) {
            if (updateApkUrl) {
              Linking.openURL(updateApkUrl).catch(() => {});
            } else {
              checkForAppUpdate();
            }
          } else {
            loadSectionInitial('home', s.selectedGenreIdx, s.selectedCountryIdx, s.searchQuery);
            setStatusNotice('Đã làm mới toàn bộ kho phim thành công!');
          }
        }
        return;
      }

      if (s.browseZone === 'top') {
        if (s.activeMenu === 'search') {
          const rowArr = KEYBOARD_ROWS[s.kbRow] ?? KEYBOARD_ROWS[0];
          if (key === 'left') {
            if (s.kbCol === 0) {
              setBrowseZone('sidebar');
              setSidebarCursor(s.activeMenuIdx);
            } else {
              setKbCol(s.kbCol - 1);
            }
          } else if (key === 'right') {
            setKbCol(Math.min(rowArr.length - 1, s.kbCol + 1));
          } else if (key === 'up') {
            if (s.kbRow === 0) {
              setBrowseZone('voiceBtn');
            } else {
              const nextR = s.kbRow - 1;
              setKbRow(nextR);
              setKbCol(Math.min(KEYBOARD_ROWS[nextR].length - 1, s.kbCol));
            }
          } else if (key === 'down') {
            if (s.kbRow < KEYBOARD_ROWS.length - 1) {
              const nextR = s.kbRow + 1;
              setKbRow(nextR);
              setKbCol(Math.min(KEYBOARD_ROWS[nextR].length - 1, s.kbCol));
            } else if (s.items.length > 0) {
              setGridIndex(0);
              setBrowseZone('grid');
            }
          } else if (key === 'select') {
            triggerKeyboardKey(rowArr[s.kbCol]);
          }
          return;
        }

        const chips: FilterChip[] = s.activeMenu === 'genre' ? GENRE_CHIPS : COUNTRY_CHIPS;
        if (key === 'left') {
          if (s.chipIndex === 0) {
            setBrowseZone('sidebar');
            setSidebarCursor(s.activeMenuIdx);
          } else {
            setChipIndex(s.chipIndex - 1);
          }
        } else if (key === 'right') {
          setChipIndex(Math.min(chips.length - 1, s.chipIndex + 1));
        } else if (key === 'up') {
          setBrowseZone('voiceBtn');
        } else if (key === 'down') {
          if (s.items.length > 0) {
            setGridIndex(0);
            setBrowseZone('grid');
          }
        } else if (key === 'select') {
          if (s.activeMenu === 'genre') setSelectedGenreIdx(s.chipIndex);
          else setSelectedCountryIdx(s.chipIndex);
        }
        return;
      }

      if (s.browseZone === 'grid') {
        if (s.items.length === 0) {
          if (key === 'left') {
            setBrowseZone('sidebar');
            setSidebarCursor(s.activeMenuIdx);
          } else if (key === 'up') {
            setBrowseZone('voiceBtn');
          } else if (key === 'select') {
            loadSectionInitial(s.activeMenu, s.selectedGenreIdx, s.selectedCountryIdx, s.searchQuery);
          }
          return;
        }

        const col = s.gridIndex % GRID_COLS;
        if (key === 'left') {
          if (col === 0) {
            setBrowseZone('sidebar');
            setSidebarCursor(s.activeMenuIdx);
          } else {
            const next = s.gridIndex - 1;
            setGridIndex(next);
          }
        } else if (key === 'right') {
          if (s.gridIndex + 1 < s.items.length) {
            const next = s.gridIndex + 1;
            setGridIndex(next);
            if (next >= s.items.length - GRID_COLS * 2) {
              loadMoreItems(
                s.activeMenu,
                s.page,
                s.selectedGenreIdx,
                s.selectedCountryIdx,
                s.searchQuery,
                s.hasMore,
                s.loading,
                s.loadingMore
              );
            }
          }
        } else if (key === 'up') {
          if (s.gridIndex >= GRID_COLS) {
            const next = s.gridIndex - GRID_COLS;
            setGridIndex(next);
            scrollGridToIndex(next);
          } else if (s.activeMenu === 'search' || s.activeMenu === 'genre' || s.activeMenu === 'country') {
            setBrowseZone('top');
          } else {
            setBrowseZone('voiceBtn');
          }
        } else if (key === 'down') {
          const curRow = Math.floor(s.gridIndex / GRID_COLS);
          const lastRow = Math.floor((s.items.length - 1) / GRID_COLS);
          let next = s.gridIndex;

          if (s.gridIndex + GRID_COLS < s.items.length) {
            next = s.gridIndex + GRID_COLS;
          } else if (curRow < lastRow) {
            next = s.items.length - 1;
          }

          if (next !== s.gridIndex) {
            setGridIndex(next);
            scrollGridToIndex(next);
          }

          if (next >= s.items.length - GRID_COLS * 2 || curRow >= lastRow) {
            loadMoreItems(
              s.activeMenu,
              s.page,
              s.selectedGenreIdx,
              s.selectedCountryIdx,
              s.searchQuery,
              s.hasMore,
              s.loading,
              s.loadingMore
            );
          }
        } else if (key === 'select') {
          const chosen = s.items[s.gridIndex];
          if (chosen) openMovieDetail(chosen);
        }
      }
    });

    return () => sub.remove();
  }, [
    checkForAppUpdate,
    loadMoreItems,
    loadSectionInitial,
    openMovieDetail,
    openVoiceSearch,
    resetOsdTimer,
    scrollEpisodesToIndex,
    scrollGridToIndex,
    startPlayback,
    triggerKeyboardKey,
    updateApkUrl,
  ]);

  const renderGridItem = useCallback(
    ({ item, index }: { item: TvMovieItem; index: number }) => (
      <MovieCard
        item={item}
        index={index}
        isFocused={browseZone === 'grid' && index === gridIndex}
        onSelect={handleSelectCard}
      />
    ),
    [browseZone, gridIndex, handleSelectCard]
  );

  // ================= RENDER FULLSCREEN VIDEO PLAYER =================
  if (screen === 'player' && detail) {
    const sv = detail.servers[serverIdx];
    const ep = sv?.episodes[playingEpIdx];
    const pct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

    return (
      <View style={styles.playerRoot} focusable={true} hasTVPreferredFocus={true}>
        <StatusBar hidden />
        {ep?.m3u8 ? (
          <Video
            ref={playerRef}
            source={{ uri: ep.m3u8 }}
            style={styles.videoFull}
            paused={paused}
            resizeMode="contain"
            onLoadStart={() => {
              setPlayerBuffering(true);
              setPlayerError('');
            }}
            onLoad={(meta) => {
              setDuration(meta.duration || 0);
              setPlayerBuffering(false);
            }}
            onBuffer={(b) => setPlayerBuffering(b.isBuffering)}
            onProgress={(p) => {
              setCurrentTime(p.currentTime);
              if (p.seekableDuration > 0) setDuration(p.seekableDuration);
            }}
            onEnd={() => {
              const eps = detail.servers[serverIdx]?.episodes ?? [];
              if (playingEpIdx + 1 < eps.length) {
                startPlayback(serverIdx, playingEpIdx + 1);
              } else {
                setScreen(detail.isLiveTv ? 'browse' : 'detail');
              }
            }}
            onError={() => {
              setPlayerBuffering(false);
              setPlayerError('Luồng phát đang bận hoặc không tương thích. Nhấn BACK để đổi Server khác.');
            }}
          />
        ) : null}

        {playerBuffering && !playerError ? (
          <View style={styles.centerOverlay}>
            <ActivityIndicator size="large" color="#22C55E" />
            <Text style={styles.bufferText}>Đang nạp luồng phim chất lượng cao...</Text>
          </View>
        ) : null}

        {playerError ? (
          <View style={styles.centerOverlay}>
            <Text style={styles.errorText}>{playerError}</Text>
          </View>
        ) : null}

        {osdVisible || paused ? (
          <View style={styles.osdContainer} pointerEvents="none">
            <View style={styles.osdTop}>
              <Text numberOfLines={1} style={styles.osdTitle}>
                {detail.title}
              </Text>
              <Text style={styles.osdSub}>
                Tập: {ep?.name || 'Full'}  •  {sv?.serverName || 'VIP'}  •  {paused ? '⏸ ĐANG TẠM DỪNG' : '▶ ĐANG PHÁT'}
              </Text>
            </View>

            <View style={styles.osdBottom}>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${pct}%` }]} />
              </View>
              <View style={styles.osdMetaRow}>
                <Text style={styles.osdTime}>
                  {formatTime(currentTime)} / {duration > 0 ? formatTime(duration) : 'LIVE'}
                </Text>
                <Text style={styles.osdHints}>
                  OK: Tạm dừng/Phát  •  ◀/▶: Tua ±15s  •  ▲/▼: Chuyển tập  •  BACK: Thoát
                </Text>
              </View>
            </View>
          </View>
        ) : null}
      </View>
    );
  }

  // ================= RENDER DETAIL SCREEN =================
  if (screen === 'detail') {
    const svList = detail?.servers ?? [];
    const epList = svList[serverIdx]?.episodes ?? [];

    return (
      <View style={styles.root} focusable={true} hasTVPreferredFocus={true}>
        <StatusBar hidden />
        <View style={styles.detailContainer}>
          {detailLoading || !detail ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color="#22C55E" />
              <Text style={styles.loadingLabel}>Đang tải thông tin phim & danh sách tập...</Text>
            </View>
          ) : (
            <>
              <View style={styles.detailTopRow}>
                <View style={styles.detailPosterWrap}>
                  {detail.posterUrl ? (
                    <ExpoImage
                      source={{ uri: detail.posterUrl }}
                      style={styles.detailPoster}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      recyclingKey={detail.id}
                      transition={0}
                    />
                  ) : (
                    <View style={[styles.detailPoster, styles.posterPlaceholder]}>
                      <Text style={styles.placeholderLogo}>L CINE</Text>
                    </View>
                  )}
                </View>

                <View style={styles.detailInfoCol}>
                  <Text numberOfLines={2} style={styles.detailTitle}>
                    {detail.title}
                  </Text>
                  {detail.originTitle ? (
                    <Text numberOfLines={1} style={styles.detailOrigin}>
                      {detail.originTitle}
                    </Text>
                  ) : null}

                  <View style={styles.badgeRow}>
                    {detail.year ? <Text style={styles.metaBadge}>{detail.year}</Text> : null}
                    <Text style={[styles.metaBadge, styles.metaBadgeGreen]}>{detail.quality}</Text>
                    <Text style={styles.metaBadge}>{detail.lang}</Text>
                    {detail.episodeCurrent ? <Text style={styles.metaBadge}>{detail.episodeCurrent}</Text> : null}
                    {detail.time ? <Text style={styles.metaBadge}>{detail.time}</Text> : null}
                  </View>

                  {detail.categories.length > 0 ? (
                    <Text numberOfLines={1} style={styles.detailGenres}>
                      Thể loại: {detail.categories.join(', ')}
                      {detail.countries.length > 0 ? `  •  Quốc gia: ${detail.countries.join(', ')}` : ''}
                    </Text>
                  ) : null}

                  <Text numberOfLines={3} style={styles.detailSynopsis}>
                    {detail.content}
                  </Text>

                  <View style={styles.detailActionsRow}>
                    <Pressable
                      accessible={false}
                      focusable={false}
                      onPress={() => epList.length > 0 && startPlayback(serverIdx, 0)}
                      style={[
                        styles.primaryBtn,
                        detailZone === 'actions' && detailActionIdx === 0 && styles.btnFocused,
                      ]}
                    >
                      <Text style={styles.primaryBtnText}>
                        {epList.length > 0 ? `▶ XEM NGAY (${epList[0].name})` : 'Chưa có link phát'}
                      </Text>
                    </Pressable>

                    <Pressable
                      accessible={false}
                      focusable={false}
                      onPress={() => setScreen('browse')}
                      style={[
                        styles.secondaryBtn,
                        detailZone === 'actions' && detailActionIdx === 1 && styles.btnFocused,
                      ]}
                    >
                      <Text style={styles.secondaryBtnText}>← Quay lại danh sách</Text>
                    </Pressable>
                  </View>
                </View>
              </View>

              {svList.length > 1 ? (
                <View style={styles.serverSection}>
                  <Text style={styles.subHeading}>Chọn Server:</Text>
                  <View style={styles.serverRow}>
                    {svList.map((sv, idx) => {
                      const isSelected = idx === serverIdx;
                      const isFocused = detailZone === 'servers' && idx === serverIdx;
                      return (
                        <Pressable
                          key={sv.serverName + idx}
                          accessible={false}
                          focusable={false}
                          onPress={() => {
                            setServerIdx(idx);
                            setEpisodeCursor(0);
                          }}
                          style={[
                            styles.serverPill,
                            isSelected && styles.serverPillSelected,
                            isFocused && styles.btnFocused,
                          ]}
                        >
                          <Text style={styles.serverPillText}>{sv.serverName}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <View style={styles.epSection}>
                <Text style={styles.subHeading}>
                  Danh sách tập ({epList.length} tập — dùng phím ▲▼◀▶ chọn tập, bấm OK để phát):
                </Text>
                <ScrollView ref={epScrollRef} accessible={false} focusable={false} style={styles.epScroll}>
                  <View style={styles.epGrid}>
                    {epList.map((ep, idx) => {
                      const isFocused = detailZone === 'episodes' && idx === episodeCursor;
                      return (
                        <Pressable
                          key={ep.slug + idx}
                          accessible={false}
                          focusable={false}
                          onPress={() => startPlayback(serverIdx, idx)}
                          style={[styles.epBtn, isFocused && styles.epBtnFocused]}
                        >
                          <Text numberOfLines={1} style={[styles.epBtnText, isFocused && styles.epBtnTextFocused]}>
                            {ep.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </ScrollView>
              </View>
            </>
          )}
        </View>
      </View>
    );
  }

  // ================= RENDER MAIN BROWSE SCREEN =================
  const currentTitle = MENU_ITEMS[activeMenuIdx]?.label ?? 'Trang chủ';
  const chipsList = activeMenu === 'genre' ? GENRE_CHIPS : activeMenu === 'country' ? COUNTRY_CHIPS : [];
  const selectedChipIdx = activeMenu === 'genre' ? selectedGenreIdx : selectedCountryIdx;
  const spotlightItem =
    !loading &&
    items.length > 0 &&
    activeMenu !== 'search' &&
    activeMenu !== 'genre' &&
    activeMenu !== 'country' &&
    activeMenu !== 'settings'
      ? items[Math.min(gridIndex, items.length - 1)]
      : null;

  return (
    <View
      style={styles.root}
      accessible={!voiceInputOpen}
      focusable={!voiceInputOpen}
      hasTVPreferredFocus={!voiceInputOpen}
    >
      <StatusBar hidden />

      <Sidebar
        activeMenuIdx={activeMenuIdx}
        sidebarCursor={sidebarCursor}
        inSidebar={browseZone === 'sidebar'}
        onSelectMenu={handleSelectSidebar}
      />

      <View style={styles.contentPane}>
        <View style={styles.topBar}>
          <Text style={styles.sectionHeaderTitle}>
            {currentTitle}
            {activeMenu !== 'settings' && !loading && items.length > 0
              ? `  •  ${items.length} ${activeMenu === 'live-tv' ? 'kênh' : 'phim'}`
              : ''}
          </Text>

          <View style={styles.topRightRow}>
            <Pressable
              accessible={false}
              focusable={false}
              onPress={openVoiceSearch}
              style={[styles.voiceTopBtn, browseZone === 'voiceBtn' && styles.voiceTopBtnFocused]}
            >
              <Text style={styles.voiceTopBtnIcon}>🎤</Text>
              <Text style={styles.voiceTopBtnText}>Tìm bằng giọng nói</Text>
            </Pressable>
            <Text style={styles.remoteHint}>▲▼◀▶ Lướt  •  OK Chọn  •  BACK Quay lại</Text>
          </View>
        </View>

        {/* CINEMA LIVE SPOTLIGHT STRIP — reuses cached posterUrl for 0ms lag */}
        {spotlightItem ? (
          <View style={styles.spotlightCard}>
            <View style={styles.spotlightThumbWrap}>
              {spotlightItem.posterUrl ? (
                <ExpoImage
                  source={{ uri: spotlightItem.posterUrl }}
                  style={styles.spotlightThumb}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  recyclingKey={spotlightItem.id}
                  transition={0}
                />
              ) : (
                <View style={[styles.spotlightThumb, styles.posterPlaceholder]}>
                  <Text style={styles.placeholderLogo}>L CINE</Text>
                </View>
              )}
            </View>
            <View style={styles.spotlightInfo}>
              <Text numberOfLines={1} style={styles.spotlightTitle}>
                {spotlightItem.title}
              </Text>
              <View style={styles.spotlightMetaRow}>
                <Text style={styles.spotBadgeGreen}>{spotlightItem.quality}</Text>
                <Text style={styles.spotBadge}>{spotlightItem.lang}</Text>
                {spotlightItem.year ? <Text style={styles.spotBadge}>{spotlightItem.year}</Text> : null}
                {spotlightItem.episodeCurrent ? (
                  <Text style={styles.spotBadge}>{spotlightItem.episodeCurrent}</Text>
                ) : null}
                {spotlightItem.originTitle ? (
                  <Text numberOfLines={1} style={styles.spotlightOrigin}>
                    {spotlightItem.originTitle}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.spotlightActionHint}>
                {browseZone === 'grid'
                  ? '▶ Bấm OK để xem chi tiết & phát ngay  •  Lướt ▼ để tải thêm'
                  : '▶ Bấm phím ▶ để duyệt phim, hoặc bấm ▲ chọn Tìm kiếm giọng nói'}
              </Text>
            </View>
          </View>
        ) : null}

        {/* FILTER CHIPS FOR GENRE / COUNTRY */}
        {chipsList.length > 0 ? (
          <View style={styles.chipsWrap}>
            {chipsList.map((ch, idx) => {
              const isChosen = idx === selectedChipIdx;
              const isFocused = browseZone === 'top' && idx === chipIndex;
              return (
                <Pressable
                  key={ch.slug}
                  accessible={false}
                  focusable={false}
                  onPress={() => {
                    setChipIndex(idx);
                    if (activeMenu === 'genre') setSelectedGenreIdx(idx);
                    else setSelectedCountryIdx(idx);
                  }}
                  style={[
                    styles.chipPill,
                    isChosen && styles.chipPillSelected,
                    isFocused && styles.chipPillFocused,
                  ]}
                >
                  <Text style={[styles.chipText, (isChosen || isFocused) && styles.chipTextActive]}>
                    {ch.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {/* SEARCH & GOOGLE TV VOICE INPUT */}
        {activeMenu === 'search' ? (
          <View style={styles.searchBoxWrap}>
            <View style={styles.searchVoiceRow}>
              {voiceInputOpen ? (
                <TextInput
                  ref={voiceInputRef}
                  value={searchQuery}
                  onChangeText={(txt) => {
                    setSearchQuery(txt);
                    if (txt.trim().length >= 2) {
                      loadSectionInitial('search', selectedGenreIdx, selectedCountryIdx, txt);
                    }
                  }}
                  onSubmitEditing={() => closeVoiceSearchAndSearch(searchQuery)}
                  onBlur={() => closeVoiceSearchAndSearch(searchQuery)}
                  placeholder="Nói vào nút Micro 🎤 trên bàn phím TV hoặc Remote Sony..."
                  placeholderTextColor="#94A3B8"
                  autoFocus={true}
                  accessible={true}
                  focusable={true}
                  showSoftInputOnFocus={true}
                  returnKeyType="search"
                  style={styles.voiceTextInput}
                />
              ) : (
                <View style={styles.searchInputDisplay}>
                  <Text numberOfLines={1} style={styles.searchInputText}>
                    🔎 Từ khóa:{' '}
                    <Text style={styles.searchQueryHighlight}>
                      {searchQuery || 'Bấm nút "🎤 Tìm bằng giọng nói" ở trên hoặc gõ phím bên dưới'}
                    </Text>
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.kbContainer}>
              {KEYBOARD_ROWS.map((rArr, rIdx) => (
                <View key={`r-${rIdx}`} style={styles.kbRow}>
                  {rArr.map((kLabel, cIdx) => {
                    const isFocused = browseZone === 'top' && !voiceInputOpen && kbRow === rIdx && kbCol === cIdx;
                    const isActionKey = kLabel.length > 1;
                    return (
                      <Pressable
                        key={kLabel}
                        accessible={false}
                        focusable={false}
                        onPress={() => triggerKeyboardKey(kLabel)}
                        style={[
                          styles.kbKey,
                          isActionKey && styles.kbKeyWide,
                          isFocused && styles.kbKeyFocused,
                        ]}
                      >
                        <Text style={[styles.kbKeyText, isFocused && styles.kbKeyTextFocused]}>{kLabel}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* SETTINGS PANEL */}
        {activeMenu === 'settings' ? (
          <View style={styles.settingsWrap}>
            <Pressable
              accessible={false}
              focusable={false}
              onPress={() => {
                const nextVal = !lowRamMode;
                setLowRamMode(nextVal);
                AsyncStorage.setItem('lcine_low_ram', nextVal ? '1' : '0').catch(() => {});
              }}
              style={[
                styles.settingCard,
                browseZone === 'settings' && settingsIdx === 0 && styles.settingCardFocused,
              ]}
            >
              <View>
                <Text style={styles.settingTitle}>Chế độ tối ưu bộ nhớ RAM (Sony BRAVIA Mode)</Text>
                <Text style={styles.settingDesc}>
                  Nạp cuốn chiếu 20 phim mỗi đợt kết hợp ảo hóa FlatList giúp TV chạy siêu nhẹ, không giật lag.
                </Text>
              </View>
              <Text style={[styles.settingState, lowRamMode && styles.settingStateOn]}>
                {lowRamMode ? 'ĐANG BẬT' : 'ĐANG TẮT'}
              </Text>
            </Pressable>

            <Pressable
              accessible={false}
              focusable={false}
              onPress={() => (updateApkUrl ? Linking.openURL(updateApkUrl).catch(() => {}) : checkForAppUpdate())}
              style={[
                styles.settingCard,
                browseZone === 'settings' && settingsIdx === 1 && styles.settingCardFocused,
              ]}
            >
              <View style={styles.settingTextCol}>
                <Text style={styles.settingTitle}>Cập nhật ứng dụng L Cine TV</Text>
                <Text style={styles.settingDesc}>{updateStatus}</Text>
              </View>
              <Text style={[styles.settingState, styles.settingStateOn]}>
                {checkingUpdate ? 'ĐANG KIỂM TRA...' : updateApkUrl ? 'TẢI BẢN MỚI' : 'KIỂM TRA'}
              </Text>
            </Pressable>

            <Pressable
              accessible={false}
              focusable={false}
              onPress={() => {
                loadSectionInitial('home', selectedGenreIdx, selectedCountryIdx, searchQuery);
                setStatusNotice('Đã làm mới toàn bộ kho phim thành công!');
              }}
              style={[
                styles.settingCard,
                browseZone === 'settings' && settingsIdx === 2 && styles.settingCardFocused,
              ]}
            >
              <View style={styles.settingTextCol}>
                <Text style={styles.settingTitle}>Làm mới kho phim & kênh truyền hình</Text>
                <Text style={styles.settingDesc}>
                  L Cine ANDROID TV v{APP_VERSION}  •  60fps Virtualized Grid + 114 Kênh TV + Giọng nói
                </Text>
              </View>
              <Text style={[styles.settingState, styles.settingStateOn]}>LÀM MỚI</Text>
            </Pressable>

            {statusNotice ? <Text style={styles.noticeText}>{statusNotice}</Text> : null}
          </View>
        ) : loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#22C55E" />
            <Text style={styles.loadingLabel}>Đang tải dữ liệu...</Text>
          </View>
        ) : errorMsg && items.length === 0 ? (
          <View style={styles.centerBox}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : (
          <FlatList
            ref={flatListRef}
            data={items}
            numColumns={GRID_COLS}
            keyExtractor={(item, idx) => `${item.id}-${idx}`}
            renderItem={renderGridItem}
            extraData={browseZone === 'grid' ? gridIndex : -1}
            columnWrapperStyle={styles.gridRowWrap}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={3}
            removeClippedSubviews={true}
            getItemLayout={(_, index) => ({
              length: ROW_HEIGHT,
              offset: ROW_HEIGHT * index,
              index,
            })}
            accessible={false}
            focusable={false}
            showsVerticalScrollIndicator={false}
            ListFooterComponent={
              items.length > 0 ? (
                <View style={styles.scrollFooter}>
                  {loadingMore ? (
                    <View style={styles.loadingMoreRow}>
                      <ActivityIndicator size="small" color="#22C55E" />
                      <Text style={styles.scrollFooterText}>Đang tự động tải thêm phim...</Text>
                    </View>
                  ) : hasMore ? (
                    <Text style={styles.scrollFooterText}>Bấm ▼ để lướt xem thêm phim</Text>
                  ) : (
                    <Text style={styles.scrollFooterText}>Đã hiển thị toàn bộ ({items.length} mục)</Text>
                  )}
                </View>
              ) : null
            }
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#070A10',
  },
  sidebar: {
    width: 170,
    backgroundColor: '#0B1019',
    borderRightWidth: 1,
    borderRightColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 8,
    paddingVertical: 10,
    justifyContent: 'space-between',
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  logoBadge: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#22C55E',
    backgroundColor: '#0D1523',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  logoBadgeL: {
    color: '#EF4444',
    fontSize: 13.5,
    fontWeight: '900',
  },
  logoBadgePlay: {
    color: '#22C55E',
    fontSize: 10.5,
    marginLeft: 1,
  },
  brandTextWrap: {
    flex: 1,
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: '900',
    lineHeight: 18,
  },
  brandL: {
    color: '#EF4444',
  },
  brandCine: {
    color: '#22C55E',
  },
  brandSub: {
    color: '#CBD5E1',
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  brandAuthor: {
    color: '#64748B',
    fontSize: 8,
  },
  menuList: {
    flex: 1,
    justifyContent: 'space-evenly',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  menuItemActive: {
    backgroundColor: 'rgba(34, 197, 94, 0.13)',
  },
  menuItemFocused: {
    backgroundColor: 'rgba(34, 197, 94, 0.28)',
    borderColor: '#22C55E',
  },
  menuIndicator: {
    width: 3,
    height: 14,
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginRight: 6,
  },
  menuIndicatorActive: {
    backgroundColor: '#22C55E',
  },
  menuIcon: {
    width: 20,
    fontSize: 12.5,
    color: '#94A3B8',
    textAlign: 'center',
    marginRight: 6,
  },
  menuLabel: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontWeight: '600',
  },
  menuTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  contentPane: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionHeaderTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  topRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  voiceTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131C2B',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: 'rgba(34, 197, 94, 0.35)',
    gap: 5,
  },
  voiceTopBtnFocused: {
    backgroundColor: 'rgba(34, 197, 94, 0.28)',
    borderColor: '#22C55E',
  },
  voiceTopBtnIcon: {
    fontSize: 12,
  },
  voiceTopBtnText: {
    color: '#E2E8F0',
    fontSize: 11.5,
    fontWeight: '700',
  },
  remoteHint: {
    color: '#64748B',
    fontSize: 10.5,
    fontWeight: '600',
  },
  spotlightCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0E1522',
    borderRadius: 11,
    padding: 8,
    marginBottom: 9,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    gap: 12,
  },
  spotlightThumbWrap: {
    width: 118,
    height: 74,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#090D14',
  },
  spotlightThumb: {
    width: '100%',
    height: '100%',
  },
  spotlightInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  spotlightTitle: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '900',
  },
  spotlightMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 4,
  },
  spotBadgeGreen: {
    backgroundColor: '#EF4444',
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  spotBadge: {
    backgroundColor: '#192335',
    color: '#E2E8F0',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  spotlightOrigin: {
    color: '#94A3B8',
    fontSize: 11.5,
    flex: 1,
  },
  spotlightActionHint: {
    color: '#22C55E',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 5,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  chipPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#131926',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  chipPillSelected: {
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
    borderColor: 'rgba(239, 68, 68, 0.6)',
  },
  chipPillFocused: {
    backgroundColor: 'rgba(34, 197, 94, 0.25)',
    borderColor: '#22C55E',
  },
  chipText: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  searchBoxWrap: {
    marginBottom: 8,
  },
  searchVoiceRow: {
    marginBottom: 6,
  },
  voiceTextInput: {
    backgroundColor: '#121E2F',
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#22C55E',
  },
  searchInputDisplay: {
    backgroundColor: '#111827',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  searchInputText: {
    color: '#94A3B8',
    fontSize: 12.5,
  },
  searchQueryHighlight: {
    color: '#22C55E',
    fontWeight: '800',
  },
  kbContainer: {
    gap: 4,
  },
  kbRow: {
    flexDirection: 'row',
    gap: 4,
  },
  kbKey: {
    width: 38,
    height: 27,
    borderRadius: 6,
    backgroundColor: '#151C2C',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  kbKeyWide: {
    width: 68,
    backgroundColor: '#1E293B',
  },
  kbKeyFocused: {
    borderColor: '#22C55E',
    backgroundColor: 'rgba(34, 197, 94, 0.28)',
  },
  kbKeyText: {
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '700',
  },
  kbKeyTextFocused: {
    color: '#FFFFFF',
  },
  gridRowWrap: {
    gap: 10,
    marginBottom: 10,
  },
  movieCard: {
    width: '18.7%',
    height: 193,
    backgroundColor: '#101622',
    borderRadius: 9,
    overflow: 'hidden',
    borderWidth: 2.5,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  movieCardFocused: {
    borderColor: '#22C55E',
    backgroundColor: '#162536',
  },
  posterBox: {
    width: '100%',
    height: 144,
    backgroundColor: '#0A0E16',
    position: 'relative',
  },
  posterImg: {
    width: '100%',
    height: '100%',
  },
  posterPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#151F30',
  },
  placeholderLogo: {
    color: '#22C55E',
    fontWeight: '900',
    fontSize: 15,
  },
  cardTopBadges: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: 5,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cardQualityBadge: {
    backgroundColor: '#EF4444',
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  cardEpBadge: {
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    color: '#22C55E',
    fontSize: 9,
    fontWeight: '700',
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    borderRadius: 4,
    maxWidth: '65%',
  },
  cardBody: {
    paddingHorizontal: 7,
    paddingVertical: 5,
  },
  cardTitle: {
    color: '#E2E8F0',
    fontSize: 11.5,
    fontWeight: '700',
    lineHeight: 16,
  },
  cardTitleFocused: {
    color: '#22C55E',
  },
  cardSub: {
    color: '#94A3B8',
    fontSize: 10,
    lineHeight: 14,
    marginTop: 2,
  },
  scrollFooter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginBottom: 14,
  },
  loadingMoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scrollFooterText: {
    color: '#64748B',
    fontSize: 11.5,
    fontWeight: '600',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingLabel: {
    color: '#94A3B8',
    fontSize: 13,
    marginTop: 10,
  },
  errorText: {
    color: '#F87171',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  settingsWrap: {
    paddingTop: 12,
    gap: 12,
  },
  settingCard: {
    backgroundColor: '#121927',
    borderRadius: 10,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  settingCardFocused: {
    borderColor: '#22C55E',
    backgroundColor: '#172638',
  },
  settingTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  settingTextCol: {
    flex: 1,
    paddingRight: 12,
  },
  settingDesc: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 4,
  },
  settingState: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#0B0F17',
  },
  settingStateOn: {
    color: '#22C55E',
  },
  noticeText: {
    color: '#22C55E',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 6,
  },
  detailContainer: {
    flex: 1,
    padding: 22,
  },
  detailTopRow: {
    flexDirection: 'row',
    gap: 20,
  },
  detailPosterWrap: {
    width: 155,
    height: 225,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#131B2B',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  detailPoster: {
    width: '100%',
    height: '100%',
  },
  detailInfoCol: {
    flex: 1,
    justifyContent: 'space-between',
  },
  detailTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '900',
  },
  detailOrigin: {
    color: '#94A3B8',
    fontSize: 13,
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  metaBadge: {
    backgroundColor: '#182234',
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  metaBadgeGreen: {
    backgroundColor: 'rgba(34, 197, 94, 0.2)',
    color: '#22C55E',
  },
  detailGenres: {
    color: '#CBD5E1',
    fontSize: 12,
    marginTop: 6,
  },
  detailSynopsis: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
  },
  detailActionsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
  },
  primaryBtn: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 2.5,
    borderColor: 'transparent',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '900',
  },
  secondaryBtn: {
    backgroundColor: '#192335',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 2.5,
    borderColor: 'transparent',
  },
  secondaryBtnText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '700',
  },
  btnFocused: {
    borderColor: '#22C55E',
    transform: [{ scale: 1.03 }],
  },
  serverSection: {
    marginTop: 12,
  },
  subHeading: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 6,
  },
  serverRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  serverPill: {
    backgroundColor: '#141D2D',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  serverPillSelected: {
    backgroundColor: 'rgba(239, 68, 68, 0.25)',
    borderColor: '#EF4444',
  },
  serverPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  epSection: {
    flex: 1,
    marginTop: 12,
  },
  epScroll: {
    flex: 1,
  },
  epGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingBottom: 16,
  },
  epBtn: {
    width: '11.4%',
    paddingVertical: 8,
    backgroundColor: '#141D2D',
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  epBtnFocused: {
    borderColor: '#22C55E',
    backgroundColor: 'rgba(34, 197, 94, 0.28)',
  },
  epBtnText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  epBtnTextFocused: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  playerRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  videoFull: {
    width: '100%',
    height: '100%',
  },
  centerOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  bufferText: {
    color: '#E2E8F0',
    fontSize: 13,
    marginTop: 10,
    fontWeight: '600',
  },
  osdContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingVertical: 22,
  },
  osdTop: {
    backgroundColor: 'rgba(8, 11, 17, 0.84)',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
    borderLeftWidth: 4,
    borderLeftColor: '#22C55E',
  },
  osdTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
  },
  osdSub: {
    color: '#22C55E',
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 3,
  },
  osdBottom: {
    backgroundColor: 'rgba(8, 11, 17, 0.86)',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 10,
  },
  progressTrack: {
    width: '100%',
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#22C55E',
  },
  osdMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  osdTime: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  osdHints: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '600',
  },
});
