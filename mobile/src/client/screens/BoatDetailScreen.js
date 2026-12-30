import React, { useEffect, useState, useContext, useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    RefreshControl,
    TouchableOpacity,
    ActivityIndicator,
    Modal,
    FlatList,
    TextInput,
    Dimensions,
    Alert,
    Platform,
    KeyboardAvoidingView,
    Linking,
    useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import { theme } from '../../shared/theme';
import { api } from '../../shared/infrastructure/api';
import { API_BASE, getPhotoUrl, getListPhotoUrl } from '../../shared/infrastructure/config';
import { AuthContext } from '../../shared/context/AuthContext';
import { FavoritesContext } from '../../shared/context/FavoritesContext';
import AppImage from '../../shared/components/AppImage';
import {
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    Star,
    X,
    User,
    Users,
    Anchor,
    MessageCircle,
    MapPin,
    CheckCircle2,
    Share2,
    Heart,
    Shield,
    Smile,
    Minus,
    Plus,
    Clock,
    Wifi,
    Music,
    LifeBuoy,
    Sun,
    Tv,
    Bluetooth,
    Droplets,
    UtensilsCrossed,
    Video,
    ShieldCheck,
} from 'lucide-react-native';
import { isYamapNativeAvailable } from '../../shared/yamapNative';
import { ensureYamapInitialized } from '../../shared/yamapInit';
import MapLocationPin from '../../shared/components/MapLocationPin';
import { WebView } from 'react-native-webview';

const { width, height } = Dimensions.get('window');
const NAVY = '#1B365D';
const IMAGE_HEIGHT = 300;

const isYamapAvailable = isYamapNativeAvailable;
let YaMap = null;
let YamapMarker = null;
if (isYamapAvailable) {
    try {
        const yamap = require('react-native-yamap-plus');
        YaMap = yamap.Yamap;
        YamapMarker = yamap.Marker;
    } catch (_) {}
}

const resolvePhotoUri = (src) => getPhotoUrl(src) || 'https://placehold.co/800x600/png';
const resolveVideoUri = (src) => getPhotoUrl(src) || src || null;
const WATER_SPORTS_OPTIONS = ['Вейксерф', 'Вейкборд', 'Водные лыжи'];
const isTugboat = (name) => (name || '').toLowerCase().includes('буксировщик');

const DEFAULT_PRICING_TIERS = [
    { hours: 2, multiplier: 2 },
    { hours: 3, multiplier: 3 },
    { hours: 4, multiplier: 4 },
    { hours: 6, multiplier: 5.5 },
    { hours: 8, multiplier: 7 },
];

const formatDuration = (minutes) => {
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs === 0) return `${mins} мин`;
    if (mins === 0) {
        if (hrs === 1) return '1 час';
        if (hrs < 5) return `${hrs} часа`;
        return `${hrs} часов`;
    }
    return `${hrs} ч ${mins} мин`;
};

const formatDurationCompact = (minutes) => {
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs === 0) return `${mins} мин`;
    if (mins === 0) return `${hrs} ч`;
    if (mins === 30) return `${hrs},5 ч`;
    return formatDuration(minutes);
};

const AMENITY_ICONS = {
    gps: ShieldCheck, wifi: Wifi, bluetooth: Bluetooth, audio: Music, tv: Tv,
    shower: Droplets, kitchen: UtensilsCrossed, sunroof: Sun, anchor: Anchor, lifevest: LifeBuoy,
    'GPS-навигация': ShieldCheck, 'Wi-Fi': Wifi, 'Bluetooth': Bluetooth, 'Аудиосистема': Music,
    'Телевизор': Tv, 'Душ': Droplets, 'Кухня': UtensilsCrossed, 'Тент от солнца': Sun,
    'Якорь': Anchor, 'Спасжилеты': LifeBuoy, 'Спасательные жилеты': LifeBuoy,
    'Туалет': Droplets, 'Кондиционер': Sun, 'Холодильник': UtensilsCrossed,
    'Трап для купания': LifeBuoy, 'Эхолот': ShieldCheck,
};

const TIME_SLOTS = [];
for (let h = 6; h <= 23; h++) {
    TIME_SLOTS.push(`${String(h).padStart(2, '0')}:00`);
    TIME_SLOTS.push(`${String(h).padStart(2, '0')}:30`);
}
const slotToMinutes = (slot) => {
    const [h, m] = slot.split(':').map(Number);
    return h * 60 + m;
};
const minutesToSlot = (total) => {
    const h = Math.floor(total / 60);
    const m = total % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};
const isSlotInBusyInterval = (slot, busyIntervals = []) =>
    busyIntervals.some((b) => {
        const t = slotToMinutes(slot);
        const start = slotToMinutes(b.start);
        const end = slotToMinutes(b.end);
        return t >= start && t < end;
    });
const isStartTimeValid = (slot, durationMin, busyIntervals = []) => {
    if (isSlotInBusyInterval(slot, busyIntervals)) return false;
    const startMin = slotToMinutes(slot);
    const endMin = startMin + durationMin;
    return busyIntervals.every((b) => {
        const bStart = slotToMinutes(b.start);
        const bEnd = slotToMinutes(b.end);
        return endMin <= bStart || startMin >= bEnd;
    });
};

/** Возвращает слоты времени, доступные для бронирования: от начала работы до (конец работы - длительность) */
const getAvailableTimeSlotsBySchedule = (boat, date, durationMin) => {
    let startStr = '09:00';
    let endStr = '20:00';
    if (boat?.schedule_weekday_hours || boat?.schedule_weekend_hours) {
        let sh = boat.schedule_weekday_hours;
        if (typeof sh === 'string') try { sh = JSON.parse(sh); } catch { sh = null; }
        let weh = boat.schedule_weekend_hours;
        if (typeof weh === 'string') try { weh = JSON.parse(weh); } catch { weh = null; }
        const isWeekend = date && (date.getDay() === 0 || date.getDay() === 6);
        const schedule = isWeekend ? (weh && typeof weh === 'object' ? weh : sh) : (sh && typeof sh === 'object' ? sh : weh);
        if (schedule && schedule.start) startStr = schedule.start;
        if (schedule && schedule.end) endStr = schedule.end;
    }
    const startMin = slotToMinutes(startStr);
    const endMin = slotToMinutes(endStr);
    const latestStartMin = endMin - durationMin;
    return TIME_SLOTS.filter((slot) => {
        const slotMin = slotToMinutes(slot);
        return slotMin >= startMin && slotMin <= latestStartMin;
    });
};

// Календарь: Пн–Вс, рабочие дни катера и полностью занятые
const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const getWeekdayKey = (d) => WEEKDAY_KEYS[d.getDay()];
// Локальная дата YYYY-MM-DD (не UTC), чтобы не сдвигать день при разных часовых поясах
const toLocalDateKey = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};
// В БД время хранится как TIMESTAMPTZ, но бизнес-логика и слоты расписания трактуются
// как время лодки. Пока лодка без индивидуального timezone — используем Europe/Moscow.
const BOOKING_TIME_ZONE = 'Europe/Moscow';

/** Europe/Moscow wall-time (YYYY-MM-DD HH:mm) → ISO (UTC) для TIMESTAMPTZ */
const zonedWallTimeToIso = (timeZone, year, monthIndex, day, hour, minute) => {
    const targetUtcMillis = Date.UTC(year, monthIndex, day, hour, minute, 0);

    const dtf = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    });

    const partsToUtcMillis = (parts) => {
        const get = (type) => {
            const p = parts.find((x) => x.type === type);
            return p ? parseInt(p.value, 10) : NaN;
        };
        const y = get('year');
        const m = get('month');
        const d = get('day');
        const h = get('hour');
        const mi = get('minute');
        const s = get('second');
        return Date.UTC(y, m - 1, d, h, mi, s);
    };

    // Итеративно уточняем offset (на случай переходов по DST).
    let utcMillis = targetUtcMillis;
    for (let i = 0; i < 2; i++) {
        const date = new Date(utcMillis);
        const parts = dtf.formatToParts(date);
        const tzAsUtcMillis = partsToUtcMillis(parts);
        const offset = tzAsUtcMillis - utcMillis;
        utcMillis = targetUtcMillis - offset;
    }
    return new Date(utcMillis).toISOString();
};

/** (dateObj + 'ЧЧ:ММ') → ISO в UTC, трактуя wall-time как Europe/Moscow */
const slotToIsoInBookingTz = (dateObj, timeHHMM) => {
    const parts = String(timeHHMM || '00:00').split(':');
    const hh = parseInt(parts[0], 10) || 0;
    const mm = parseInt(parts[1], 10) || 0;
    return zonedWallTimeToIso(
        BOOKING_TIME_ZONE,
        dateObj.getFullYear(),
        dateObj.getMonth(),
        dateObj.getDate(),
        hh,
        mm
    );
};
const toDateKey = (d) => toLocalDateKey(d);
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const getCalendarGrid = (monthDate) => {
    const y = monthDate.getFullYear();
    const m = monthDate.getMonth();
    const first = new Date(y, m, 1);
    let start = new Date(first);
    const dow = first.getDay();
    const toMonday = dow === 0 ? 6 : dow - 1;
    start.setDate(start.getDate() - toMonday);
    const grid = [];
    for (let row = 0; row < 6; row++) {
        for (let col = 0; col < 7; col++) {
            const cell = new Date(start);
            cell.setDate(start.getDate() + row * 7 + col);
            grid.push({
                date: cell,
                isCurrentMonth: cell.getMonth() === m,
            });
        }
    }
    return grid;
};

function pluralizeBookings(n) {
    if (n === 1) return 'бронирование';
    if (n >= 2 && n <= 4) return 'бронирования';
    return 'бронирований';
}

function normalizeDisplayName(raw) {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const m = s.match(/^(.+)\s+\1$/);
    if (m && m[1]) return m[1].trim();
    const words = s.split(' ').filter(Boolean);
    if (words.length >= 2 && words.length % 2 === 0) {
        const half = words.length / 2;
        const first = words.slice(0, half).join(' ');
        const second = words.slice(half).join(' ');
        if (first === second) return first;
    }
    return s;
}

export default function BoatDetailScreen({ route, navigation }) {
    const insets = useSafeAreaInsets();
    const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
    const isTablet = viewportWidth >= 768;
    const isTabletLandscape = isTablet && viewportWidth > viewportHeight;
    const gallerySideInset = isTablet ? 16 : 0;
    const galleryGap = isTablet ? 12 : 0;
    const heroCardWidth = isTablet
        ? Math.min(920, Math.max(700, viewportWidth - 180))
        : width;
    const gallerySnap = heroCardWidth + galleryGap;
    const { user } = useContext(AuthContext);
    const favCtx = useContext(FavoritesContext);
    const toggleFavorite = favCtx?.toggleFavorite || (() => {});
    const isFavorite = favCtx?.isFavorite || (() => false);
    const { boatId } = route.params || {};
    const [boat, setBoat] = useState(null);
    const [loading, setLoading] = useState(true);
    const [reviews, setReviews] = useState([]);
    const [reviewsLoading, setReviewsLoading] = useState(false);
    const [reviewsVisible, setReviewsVisible] = useState(false);
    const [writeReviewVisible, setWriteReviewVisible] = useState(false);
    const [reviewRating, setReviewRating] = useState(5);
    const [reviewText, setReviewText] = useState('');
    const [reviewSubmitting, setReviewSubmitting] = useState(false);
    const [photoIndex, setPhotoIndex] = useState(0);
    const [photoGalleryVisible, setPhotoGalleryVisible] = useState(false);
    const [videoModalVisible, setVideoModalVisible] = useState(false);
    const [videoIndex, setVideoIndex] = useState(0);
    const galleryFlatListRef = useRef(null);
    const [descExpanded, setDescExpanded] = useState(false);
    const [rulesExpanded, setRulesExpanded] = useState(false);
    const [specsOpen, setSpecsOpen] = useState(false);
    const [featuresExpanded, setFeaturesExpanded] = useState(false);
    const [bookingOptionsExpanded, setBookingOptionsExpanded] = useState(false);
    const [similarBoats, setSimilarBoats] = useState([]);
    const [selectedDuration, setSelectedDuration] = useState(null);
    const [bookingVisible, setBookingVisible] = useState(false);
    const [bookingSuccessVisible, setBookingSuccessVisible] = useState(false);
    const [bookDate, setBookDate] = useState(() => new Date());
    const [bookShowDatePicker, setBookShowDatePicker] = useState(false);
    const [bookTime, setBookTime] = useState(null);
    const [bookShowTimePicker, setBookShowTimePicker] = useState(false);
    const [pendingTime, setPendingTime] = useState(null);
    const [calendarMonth, setCalendarMonth] = useState(() => new Date());
    const [fullyBookedDates, setFullyBookedDates] = useState(new Set());
    const [bookHours, setBookHours] = useState(60);
    const [bookCaptain, setBookCaptain] = useState(true);
    const [bookPassengers, setBookPassengers] = useState(1);
    const [busyIntervals, setBusyIntervals] = useState([]);
    const [busySlotsLoading, setBusySlotsLoading] = useState(false);
    const [mapModalVisible, setMapModalVisible] = useState(false);
    const [mapViewReady, setMapViewReady] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const scrollRef = useRef(null);

    useEffect(() => {
        if (!mapModalVisible) {
            setMapViewReady(false);
            return;
        }
        let cancelled = false;
        ensureYamapInitialized().then((ok) => {
            if (!cancelled && ok) setMapViewReady(true);
        });
        return () => { cancelled = true; };
    }, [mapModalVisible]);

    const fetchBusyIntervals = useCallback(async (date) => {
        if (!boatId || !date) return;
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        const dateStr = `${y}-${m}-${d}`;
        setBusySlotsLoading(true);
        try {
            const res = await api.get(`/boats/${boatId}/availability`, { params: { date: dateStr } });
            setBusyIntervals(Array.isArray(res.data?.busy) ? res.data.busy : []);
        } catch (e) {
            console.log('Availability fetch error:', e);
            setBusyIntervals([]);
        } finally {
            setBusySlotsLoading(false);
        }
    }, [boatId]);

    const scrollToCancellationPolicy = () => {
        if (scrollRef.current) scrollRef.current.scrollToEnd({ animated: true });
    };

    const openChatWithOwner = useCallback(async () => {
        if (!boatId) return;
        try {
            const res = await api.post('/chats', { boat_id: boatId });
            const chat = res.data;
            if (chat && chat.id) {
                navigation.navigate('ChatDetail', { chatId: chat.id });
            } else {
                Alert.alert('Ошибка', 'Не удалось открыть чат');
            }
        } catch (e) {
            const msg = e.response?.data?.error || 'Не удалось открыть чат';
            Alert.alert('Ошибка', msg);
        }
    }, [boatId, navigation]);

    useEffect(() => {
        if (boatId) fetchBoat();
    }, [boatId]);

    useFocusEffect(
        useCallback(() => {
            if (boatId) fetchBoat();
        }, [boatId]),
    );

    const fetchBoat = async () => {
        try {
            const res = await api.get(`/boats/${boatId}`);
            setBoat(res.data);
            fetchSimilar(res.data);
            fetchReviewsData();
        } catch (e) {
            console.log('Error fetching boat', e);
        } finally {
            setLoading(false);
        }
    };

    const onRefresh = useCallback(async () => {
        if (!boatId) return;
        setRefreshing(true);
        try {
            await fetchBoat();
        } finally {
            setRefreshing(false);
        }
    }, [boatId]);

    const fetchSimilar = async (currentBoat) => {
        try {
            const res = await api.get('/boats', { params: { lat: 55.75, lng: 37.62, radius: 50, limit: 200 } });
            const list = (Array.isArray(res.data) ? res.data : []).filter(
                (b) => b.id !== currentBoat.id,
            );
            setSimilarBoats(list.slice(0, 5));
        } catch (_) {}
    };

    const fetchReviewsData = async () => {
        try {
            const res = await api.get(`/boats/${boatId}/reviews`);
            setReviews(Array.isArray(res.data) ? res.data : []);
        } catch (_) {
            setReviews([]);
        }
    };

    const openReviewsModal = async () => {
        setReviewsVisible(true);
        setReviewsLoading(true);
        setWriteReviewVisible(false);
        setReviewRating(5);
        setReviewText('');
        try {
            const res = await api.get(`/boats/${boatId}/reviews`);
            setReviews(Array.isArray(res.data) ? res.data : []);
        } catch (_) {
            setReviews([]);
        } finally {
            setReviewsLoading(false);
        }
    };

    const openWriteReview = () => {
        if (!user) {
            Alert.alert('Вход в аккаунт', 'Войдите, чтобы оставить отзыв', [
                { text: 'Отмена', style: 'cancel' },
                { text: 'Войти', onPress: () => navigation.navigate('Login', { fromProfile: false }) },
            ]);
            return;
        }
        setWriteReviewVisible(true);
        setReviewRating(5);
        setReviewText('');
    };

    const submitReview = async () => {
        if (!user) return;
        const textClean = (reviewText || '').trim();
        if (textClean.length < 20) {
            Alert.alert('Слишком короткий отзыв', 'Пожалуйста, напишите хотя бы 20 символов.');
            return;
        }
        setReviewSubmitting(true);
        try {
            await api.post(`/boats/${boatId}/reviews`, { rating: reviewRating, text: textClean });
            Alert.alert('Отправлено', 'Отзыв отправлен и появится после модерации.');
            setWriteReviewVisible(false);
            setReviewText('');
            setReviewRating(5);
            // Не обновляем список сразу: отзыв появится после утверждения модератором
        } catch (err) {
            const msg = err.response?.data?.error || 'Не удалось отправить отзыв';
            Alert.alert('Ошибка', msg);
        } finally {
            setReviewSubmitting(false);
        }
    };

    if (loading) {
        return (
            <View style={styles.centered}>
                <ActivityIndicator size="large" color={NAVY} />
            </View>
        );
    }
    if (!boat) {
        return (
            <View style={styles.centered}>
                <Text style={{ fontSize: 18, fontFamily: theme.fonts.semiBold, color: NAVY }}>
                    Катер не найден
                </Text>
            </View>
        );
    }

    const photos = boat.photos?.length ? boat.photos.map(resolvePhotoUri) : ['https://placehold.co/800x600/png'];
    const videoUrisRaw = Array.isArray(boat.video_uris)
        ? boat.video_uris
        : (typeof boat.video_uris === 'string' ? (() => {
            try { return JSON.parse(boat.video_uris); } catch (_) { return []; }
        })() : []);
    const videoUris = (Array.isArray(videoUrisRaw) ? videoUrisRaw : [])
        .map(resolveVideoUri)
        .filter((u, i, arr) =>
            typeof u === 'string' &&
            u.trim().length > 0 &&
            !u.startsWith('file://') &&
            !u.startsWith('content://') &&
            arr.indexOf(u) === i
        );
    const activeVideoUri = videoUris[videoIndex] || null;
    const description = boat.description || '';
    const descShort = description.length > 160 ? description.slice(0, 160) + '...' : description;
    const rulesText = boat.rules || '';
    const rulesShort = rulesText.length > 160 ? rulesText.slice(0, 160) + '...' : rulesText;
    const amenitiesRaw = boat.amenities?.length ? boat.amenities : [];
    const amenities = amenitiesRaw.filter((a) => !WATER_SPORTS_OPTIONS.includes(typeof a === 'string' ? a : ''));
    const rating = boat.rating ?? 0;
    const reviewsCount = boat.reviews_count ?? 0;
    const favorite = isFavorite(boat.id);
    const basePrice = Number(boat.price_per_hour) || 0;
    const minDuration = boat.schedule_min_duration || 60;
    const serverTiers = boat.price_tiers;
    const hasServerTiers = Array.isArray(serverTiers) && serverTiers.length > 0;

    let weekendBase = boat.price_weekend != null && String(boat.price_weekend).trim() !== '' ? Number(boat.price_weekend) : null;
    if (weekendBase == null && hasServerTiers) {
        const firstWithWeekend = serverTiers.find(
            (t) => t.price_weekend != null && String(t.price_weekend).trim() !== '' && Number(t.price) > 0
        );
        if (firstWithWeekend) {
            const ratio = Number(firstWithWeekend.price_weekend) / Number(firstWithWeekend.price);
            weekendBase = Math.round(basePrice * ratio);
        }
    }
    const displayTiers = hasServerTiers
        ? [
              { durationMin: minDuration, price: basePrice, priceWeekend: weekendBase },
              ...serverTiers.map((t) => ({
                  durationMin: t.duration,
                  price: Number(t.price) || 0,
                  priceWeekend: t.price_weekend != null && String(t.price_weekend).trim() !== '' ? Number(t.price_weekend) : null,
              })),
          ]
        : DEFAULT_PRICING_TIERS.map((t) => {
              const durationMin = t.hours * 60;
              return {
                  durationMin,
                  price: Math.round(basePrice * t.multiplier),
                  priceWeekend: weekendBase != null
                      ? Math.round(weekendBase * (durationMin / minDuration))
                      : null,
              };
          });

    const minDurationLabel = formatDuration(minDuration);

    const getPrice = (durationMin) => {
        const exact = displayTiers.find((t) => t.durationMin === durationMin);
        if (exact) return exact.price;
        const pricePerMin = basePrice / minDuration;
        return Math.round(pricePerMin * durationMin);
    };

    const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;
    const getPriceForDate = (date, durationMin) => {
        const exact = displayTiers.find((t) => t.durationMin === durationMin);
        const weekdayPrice = exact ? exact.price : getPrice(durationMin);
        if (isWeekend(date)) {
            if (exact?.priceWeekend != null) return exact.priceWeekend;
            const withWeekend = displayTiers.find((t) => t.priceWeekend != null);
            if (withWeekend) {
                const ratio = withWeekend.priceWeekend / withWeekend.price;
                return Math.round(weekdayPrice * ratio);
            }
        }
        return weekdayPrice;
    };

    const handleBook = () => {
        if (!user) {
            navigation.navigate('Login', { fromProfile: false });
            return;
        }
        const dur = selectedDuration || displayTiers[0]?.durationMin || 120;
        setBookHours(dur);
        setBookingVisible(true);
    };

    const bookPrice = getPriceForDate(bookDate, bookHours);
    const formatBookDate = (d) =>
        d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

    const onBookDateChange = (event, selected) => {
        setBookShowDatePicker(Platform.OS === 'ios');
        if (selected) setBookDate(selected);
    };

    const formatBookTime = (slot) => slot || '';

    const submitBooking = async () => {
        try {
            await api.post('/bookings', {
                boat_id: boat.id,
                start_at: slotToIsoInBookingTz(bookDate, bookTime || '00:00'),
                hours: bookHours,
                passengers: bookPassengers,
                captain: bookCaptain,
                total_price: getPriceForDate(bookDate, bookHours),
            });
            setBookingVisible(false);
            setBookingSuccessVisible(true);
        } catch (e) {
            Alert.alert('Ошибка', e.response?.data?.error || 'Не удалось отправить запрос');
        }
    };

    const paymentPolicyText = String(boat.payment_policy || '').trim();
    const hasPaymentPolicy = paymentPolicyText.length > 0;
    const hasCancellationPolicy = !!(boat.cancellation_policy && String(boat.cancellation_policy).trim());
    const responseSpeedLabel =
        boat?.response_rate != null && Number.isFinite(Number(boat.response_rate))
            ? `${Math.round(Number(boat.response_rate))}%`
            : '—';
    const responseRateValue =
        boat?.response_rate != null && Number.isFinite(Number(boat.response_rate))
            ? Math.round(Number(boat.response_rate))
            : null;
    const responseBadgeColors =
        responseRateValue == null
            ? { bg: '#E5E7EB', fg: '#4B5563' }
            : responseRateValue < 50
                ? { bg: '#FEE2E2', fg: '#B91C1C' }
                : responseRateValue < 80
                    ? { bg: '#FFEDD5', fg: '#C2410C' }
                    : { bg: '#DCFCE7', fg: '#166534' };

    const mapLat = boat.lat != null ? Number(boat.lat) : NaN;
    const mapLon = boat.lng != null ? Number(boat.lng) : NaN;
    const hasMapCoords = Number.isFinite(mapLat) && Number.isFinite(mapLon);

    return (
        <View style={styles.container}>
            <ScrollView
                ref={scrollRef}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 100 + insets.bottom }}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            >
                {/* ============ HERO PHOTO ============ */}
                <View style={[styles.gallery, { marginTop: insets.top }]}>
                    <FlatList
                        horizontal
                        data={photos}
                        keyExtractor={(uri, i) => `${uri}-${i}`}
                        pagingEnabled={!isTablet}
                        snapToInterval={isTablet ? gallerySnap : undefined}
                        decelerationRate={isTablet ? 'fast' : 'normal'}
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={isTablet ? styles.galleryScrollContentTablet : undefined}
                        initialNumToRender={1}
                        maxToRenderPerBatch={2}
                        windowSize={3}
                        removeClippedSubviews
                        getItemLayout={(_, index) => {
                            const slideWidth = isTablet ? gallerySnap : width;
                            return { length: slideWidth, offset: slideWidth * index, index };
                        }}
                        onMomentumScrollEnd={(e) => {
                            const slideWidth = isTablet ? gallerySnap : width;
                            setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / slideWidth));
                        }}
                        renderItem={({ item: uri, index: i }) => (
                            <TouchableOpacity
                                activeOpacity={1}
                                onPress={() => {
                                    setPhotoIndex(i);
                                    setPhotoGalleryVisible(true);
                                }}
                                style={[
                                    styles.heroImageWrap,
                                    isTablet && {
                                        width: heroCardWidth,
                                        marginRight: galleryGap,
                                        borderRadius: 14,
                                        overflow: 'hidden',
                                    },
                                ]}
                            >
                                <AppImage
                                    uri={uri}
                                    style={[styles.heroImage, isTablet && { width: heroCardWidth, height: 440 }]}
                                    resizeMode="cover"
                                    recyclingKey={uri}
                                />
                            </TouchableOpacity>
                        )}
                    />
                    <LinearGradient
                        colors={['rgba(0,0,0,0.35)', 'transparent', 'transparent']}
                        style={StyleSheet.absoluteFill}
                        pointerEvents="none"
                    />
                    <View
                        style={[
                            styles.topNav,
                            {
                                paddingTop: 8,
                                left: gallerySideInset,
                                right: gallerySideInset,
                            },
                        ]}
                    >
                        <TouchableOpacity style={styles.navBtn} onPress={() => navigation.goBack()}>
                            <ChevronLeft size={22} color={NAVY} />
                        </TouchableOpacity>
                        <View style={styles.navRight}>
                            <TouchableOpacity style={styles.navBtn} onPress={() => Alert.alert('Поделиться', 'В следующей версии.')}>
                                <Share2 size={20} color={NAVY} />
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.navBtn} onPress={() => toggleFavorite(boat)}>
                                <Heart size={20} color={favorite ? '#ef4444' : NAVY} fill={favorite ? '#ef4444' : 'transparent'} />
                            </TouchableOpacity>
                        </View>
                    </View>
                    {photos.length > 1 && (
                        <View style={styles.photoCounter}>
                            <Text style={styles.photoCounterText}>
                                {photoIndex + 1}/{photos.length}
                            </Text>
                        </View>
                    )}
                    {photos.length > 1 && (
                        <View style={styles.dots}>
                            {photos.map((_, i) => (
                                <View key={i} style={[styles.dot, i === photoIndex && styles.dotActive]} />
                            ))}
                        </View>
                    )}
                    {videoUris.length > 0 && (
                        <TouchableOpacity
                            style={styles.videoBadge}
                            activeOpacity={0.85}
                            onPress={() => {
                                setVideoIndex(0);
                                setVideoModalVisible(true);
                            }}
                        >
                            <Video size={14} color="#fff" />
                            <Text style={styles.videoBadgeText}>Видео: {videoUris.length}</Text>
                        </TouchableOpacity>
                    )}
                </View>

                {/* Full-screen photo gallery modal */}
                <Modal
                    visible={photoGalleryVisible}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setPhotoGalleryVisible(false)}
                >
                    {(() => {
                        const gallerySlideHeight = Math.max(240, viewportHeight - insets.top - insets.bottom - 40);
                        return (
                    <>
                    <View style={[fsGalleryStyles.overlay, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
                        <TouchableOpacity
                            style={[fsGalleryStyles.closeBtn, { top: insets.top + 8 }]}
                            onPress={() => setPhotoGalleryVisible(false)}
                            hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
                        >
                            <X size={28} color="#fff" />
                        </TouchableOpacity>
                        <FlatList
                            key={`gallery-${viewportWidth}x${viewportHeight}`}
                            ref={galleryFlatListRef}
                            data={photos}
                            keyExtractor={(_, i) => String(i)}
                            horizontal
                            pagingEnabled
                            showsHorizontalScrollIndicator={false}
                            initialScrollIndex={Math.min(photoIndex, photos.length - 1)}
                            getItemLayout={(_, index) => ({ length: viewportWidth, offset: viewportWidth * index, index })}
                            onMomentumScrollEnd={(e) =>
                                setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / viewportWidth))
                            }
                            renderItem={({ item: uri }) => (
                                <View style={[fsGalleryStyles.slide, { width: viewportWidth, height: gallerySlideHeight }]}>
                                    <AppImage
                                        uri={uri}
                                        style={[fsGalleryStyles.fullImage, { width: viewportWidth, height: gallerySlideHeight }]}
                                        resizeMode="contain"
                                        recyclingKey={uri}
                                    />
                                </View>
                            )}
                        />
                        {photos.length > 1 && (
                            <>
                                <TouchableOpacity
                                    style={[fsGalleryStyles.navBtn, fsGalleryStyles.navLeft]}
                                    onPress={() => {
                                        const next = Math.max(0, photoIndex - 1);
                                        setPhotoIndex(next);
                                        galleryFlatListRef.current?.scrollToIndex({ index: next, animated: true });
                                    }}
                                    disabled={photoIndex <= 0}
                                >
                                    <ChevronLeft size={36} color={photoIndex <= 0 ? 'rgba(255,255,255,0.3)' : '#fff'} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[fsGalleryStyles.navBtn, fsGalleryStyles.navRight]}
                                    onPress={() => {
                                        const next = Math.min(photos.length - 1, photoIndex + 1);
                                        setPhotoIndex(next);
                                        galleryFlatListRef.current?.scrollToIndex({ index: next, animated: true });
                                    }}
                                    disabled={photoIndex >= photos.length - 1}
                                >
                                    <ChevronRight size={36} color={photoIndex >= photos.length - 1 ? 'rgba(255,255,255,0.3)' : '#fff'} />
                                </TouchableOpacity>
                                <View style={[fsGalleryStyles.counter, { bottom: insets.bottom + 24 }]}>
                                    <Text style={fsGalleryStyles.counterText}>
                                        {photoIndex + 1}/{photos.length}
                                    </Text>
                                </View>
                            </>
                        )}
                    </View>
                    </>
                        );
                    })()}
                </Modal>

                <Modal
                    visible={videoModalVisible}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setVideoModalVisible(false)}
                >
                    <View style={[styles.videoModalOverlay, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}>
                        <View style={styles.videoModalCard}>
                            <View style={styles.videoModalHeader}>
                                <Text style={styles.videoModalTitle}>Видео катера</Text>
                                <TouchableOpacity
                                    onPress={() => setVideoModalVisible(false)}
                                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                >
                                    <X size={22} color="#fff" />
                                </TouchableOpacity>
                            </View>
                            {activeVideoUri ? (
                                <View style={styles.videoWebWrap}>
                                    <WebView
                                        source={{ uri: activeVideoUri }}
                                        originWhitelist={['*']}
                                        allowsFullscreenVideo
                                        mediaPlaybackRequiresUserAction={false}
                                        allowsInlineMediaPlayback
                                        mixedContentMode="always"
                                        javaScriptEnabled
                                        domStorageEnabled
                                        style={styles.videoWeb}
                                    />
                                </View>
                            ) : (
                                <View style={styles.videoEmpty}>
                                    <Text style={styles.videoEmptyText}>Видео недоступно</Text>
                                </View>
                            )}
                            <View style={styles.videoModalFooter}>
                                {videoUris.length > 1 ? (
                                    <View style={styles.videoPager}>
                                        <TouchableOpacity
                                            style={styles.videoPagerBtn}
                                            onPress={() => setVideoIndex((v) => Math.max(0, v - 1))}
                                            disabled={videoIndex <= 0}
                                        >
                                            <ChevronLeft size={20} color={videoIndex <= 0 ? 'rgba(255,255,255,0.4)' : '#fff'} />
                                        </TouchableOpacity>
                                        <Text style={styles.videoPagerText}>{videoIndex + 1}/{videoUris.length}</Text>
                                        <TouchableOpacity
                                            style={styles.videoPagerBtn}
                                            onPress={() => setVideoIndex((v) => Math.min(videoUris.length - 1, v + 1))}
                                            disabled={videoIndex >= videoUris.length - 1}
                                        >
                                            <ChevronRight size={20} color={videoIndex >= videoUris.length - 1 ? 'rgba(255,255,255,0.4)' : '#fff'} />
                                        </TouchableOpacity>
                                    </View>
                                ) : <View />}
                            </View>
                        </View>
                    </View>
                </Modal>

                <View style={styles.content}>
                    {/* ============ TITLE + TYPE + CITY + RATING ============ */}
                    <Text style={styles.title}>{boat.title}</Text>
                    {boat.type_name ? (
                        <Text style={styles.typeLabel}>Тип судна: {boat.type_name}</Text>
                    ) : null}
                    {boat.type_name && isTugboat(boat.type_name) && (() => {
                        const waterSports = (boat.amenities || []).filter((a) => WATER_SPORTS_OPTIONS.includes(a));
                        return waterSports.length > 0 ? (
                            <Text style={styles.waterSportsLabel}>Водные виды спорта: {waterSports.join(', ')}</Text>
                        ) : null;
                    })()}
                    <TouchableOpacity
                        onPress={async () => {
                            const addr = [boat.location_country, boat.location_region, boat.location_city, boat.location_address].filter(Boolean).join(', ');
                            const appUrl = boat.lat != null && boat.lng != null
                                ? `yandexmaps://maps.yandex.ru/?pt=${boat.lng},${boat.lat}&z=16`
                                : addr ? `yandexmaps://maps.yandex.ru/?text=${encodeURIComponent(addr)}` : null;
                            const webUrl = boat.lat != null && boat.lng != null
                                ? `https://yandex.ru/maps/?pt=${boat.lng},${boat.lat}&z=16`
                                : addr ? `https://yandex.ru/maps/?text=${encodeURIComponent(addr)}` : null;
                            if (!appUrl && !webUrl) return;
                            try {
                                if (appUrl && (await Linking.canOpenURL(appUrl))) {
                                    await Linking.openURL(appUrl);
                                } else {
                                    await Linking.openURL(webUrl);
                                }
                            } catch {
                                if (webUrl) Linking.openURL(webUrl).catch(() => Alert.alert('Ошибка', 'Не удалось открыть карту'));
                            }
                        }}
                        activeOpacity={0.7}
                        disabled={!(boat.lat != null && boat.lng != null) && !([boat.location_country, boat.location_region, boat.location_city, boat.location_address].filter(Boolean).length > 0)}
                    >
                        <Text style={[styles.cityLabel, (boat.lat != null && boat.lng != null) || [boat.location_country, boat.location_region, boat.location_city, boat.location_address].some(Boolean) ? styles.addressLink : null]}>
                            {[boat.location_country, boat.location_region, boat.location_city, boat.location_address].filter(Boolean).join(', ') || '—'}
                        </Text>
                    </TouchableOpacity>
                    <Text style={styles.bookingsCountTop}>
                        {boat.bookings_count ?? 0} {pluralizeBookings(boat.bookings_count ?? 0)}
                    </Text>
                    <TouchableOpacity style={styles.ratingRow} onPress={openReviewsModal}>
                        <Star size={16} color={theme.colors.star} fill={theme.colors.star} />
                        <Text style={styles.ratingText}> {rating}</Text>
                        <Text style={styles.ratingCount}> ({reviewsCount} отзывов)</Text>
                    </TouchableOpacity>

                    {/* ============ INFO GRID 2x2 ============ */}
                    <View style={[styles.infoGrid, isTablet && styles.infoGridTablet]}>
                        <View style={styles.infoCell}>
                            <View style={[styles.infoBadge, { backgroundColor: responseBadgeColors.bg }]}>
                                <Text style={[styles.infoBadgeText, { color: responseBadgeColors.fg }]}>{responseSpeedLabel}</Text>
                            </View>
                            <Text style={styles.infoCellLabel}>Скорость{'\n'}ответа</Text>
                        </View>
                        <TouchableOpacity
                            style={[styles.infoCell, styles.infoCellBorderLeft]}
                            onPress={hasCancellationPolicy ? scrollToCancellationPolicy : undefined}
                            activeOpacity={hasCancellationPolicy ? 0.7 : 1}
                            disabled={!hasCancellationPolicy}
                        >
                            <View style={[styles.infoBadge, { backgroundColor: hasCancellationPolicy ? '#DCFCE7' : '#F3F4F6' }]}>
                                <Text style={[styles.infoBadgeText, { color: hasCancellationPolicy ? '#166534' : '#6B7280' }]}>
                                    {hasCancellationPolicy ? 'Есть' : 'Нет'}
                                </Text>
                            </View>
                            <Text style={styles.infoCellLabel}>Политика{'\n'}отмены</Text>
                        </TouchableOpacity>
                        <View style={[styles.infoCell, styles.infoCellBorderTop]}>
                            <Users size={22} color={NAVY} />
                            <Text style={styles.infoCellLabel}>До {boat.capacity || '—'}{'\n'}гостей</Text>
                        </View>
                        <View style={[styles.infoCell, styles.infoCellBorderLeft, styles.infoCellBorderTop]}>
                            <Smile size={22} color={NAVY} />
                            <Text style={styles.infoCellLabel}>
                                {boat.captain_included ? 'С капитаном' : 'Без капитана'}
                            </Text>
                        </View>
                    </View>

                    {/* ============ THE BOAT (DESCRIPTION) ============ */}
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Описание</Text>
                        <Text style={styles.bodyText}>
                            {descExpanded ? description : descShort}
                        </Text>
                        {description.length > 160 && (
                            <TouchableOpacity onPress={() => setDescExpanded(!descExpanded)}>
                                <Text style={styles.viewAll}>
                                    {descExpanded ? 'Свернуть' : 'Подробнее'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>

                    <View style={styles.divider} />

                    {/* ============ FEATURES (icons like add boat) ============ */}
                    {amenities.length > 0 && (
                        <>
                            <View style={styles.section}>
                                <Text style={styles.sectionTitle}>Удобства</Text>
                                <View style={styles.amenitiesGrid}>
                                    {(featuresExpanded ? amenities : amenities.slice(0, 6)).map((nameOrId, i) => {
                                        const IconComp = CheckCircle2;
                                        const label = typeof nameOrId === 'string' ? nameOrId : '';
                                        return (
                                            <View key={i} style={styles.amenityItem}>
                                                <View style={styles.amenityIconWrap}>
                                                    <IconComp size={20} color={NAVY} strokeWidth={1.8} />
                                                </View>
                                                <Text style={styles.amenityItemLabel} numberOfLines={1}>{label}</Text>
                                            </View>
                                        );
                                    })}
                                </View>
                                {amenities.length > 6 && (
                                    <TouchableOpacity onPress={() => setFeaturesExpanded(!featuresExpanded)}>
                                        <Text style={styles.viewAll}>
                                            {featuresExpanded ? 'Скрыть' : 'Показать все'}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                            <View style={styles.divider} />
                        </>
                    )}

                    {/* ============ SPECIFICATIONS (collapsible) ============ */}
                    <TouchableOpacity
                        style={styles.collapsibleHeader}
                        onPress={() => setSpecsOpen(!specsOpen)}
                        activeOpacity={0.7}
                    >
                        <Text style={styles.sectionTitle}>Характеристики</Text>
                        <ChevronDown
                            size={22}
                            color={NAVY}
                            style={{ transform: [{ rotate: specsOpen ? '180deg' : '0deg' }] }}
                        />
                    </TouchableOpacity>
                    {specsOpen && (
                        <View style={styles.specsContent}>
                            {boat.manufacturer ? <SpecRow label="Производитель" value={boat.manufacturer} /> : null}
                            {boat.model ? <SpecRow label="Модель" value={boat.model} /> : null}
                            <SpecRow label="Год выпуска" value={boat.year || '—'} />
                            <SpecRow label="Вместимость" value={`${boat.capacity || '—'} гостей`} />
                            <SpecRow label="Длина" value={boat.length_m ? `${boat.length_m} м` : '—'} />
                            <SpecRow label="Тип судна" value={boat.type_name || '—'} />
                        </View>
                    )}
                    <View style={styles.divider} />

                    {/* ============ BOOKING OPTIONS ============ */}
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Варианты бронирования</Text>
                        <View style={[styles.bookingCard, isTablet && styles.bookingCardTablet]}>
                            <Text style={styles.bookingCardTitle}>
                                {boat.captain_included ? 'С капитаном' : 'Аренда'}
                            </Text>
                            <View style={styles.bookingDivider} />
                            {(bookingOptionsExpanded ? displayTiers : displayTiers.slice(0, 4)).map((tier, i) => {
                                const isFirst = i === 0;
                                const sel = selectedDuration === tier.durationMin;
                                return (
                                    <TouchableOpacity
                                        key={tier.durationMin}
                                        style={[
                                            styles.pricingRow,
                                            sel && styles.pricingRowActive,
                                        ]}
                                        onPress={() => setSelectedDuration(tier.durationMin)}
                                        activeOpacity={0.7}
                                    >
                                        <Text
                                            style={[
                                                styles.pricingHours,
                                                sel && styles.pricingTextActive,
                                            ]}
                                        >
                                            {formatDuration(tier.durationMin)}
                                        </Text>
                                        <View style={styles.pricingPriceWrap}>
                                            <Text
                                                style={[
                                                    isFirst ? styles.pricingPriceBase : styles.pricingPrice,
                                                    sel && styles.pricingTextActive,
                                                ]}
                                            >
                                                {tier.price.toLocaleString('ru-RU')} ₽
                                            </Text>
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                        {displayTiers.length > 4 && (
                            <TouchableOpacity
                                onPress={() => setBookingOptionsExpanded(!bookingOptionsExpanded)}
                                style={[styles.viewAllBtn, isTablet && styles.viewAllBtnTablet]}
                                activeOpacity={0.7}
                            >
                                <Text style={[styles.viewAll, { marginTop: 0, fontFamily: theme.fonts.semiBold }]}>
                                    {bookingOptionsExpanded ? 'Скрыть' : 'Показать все'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>

                    <View style={styles.divider} />

                    {/* ============ REVIEWS ============ */}
                    <View style={styles.section}>
                        <View style={styles.reviewsHeaderRow}>
                            <Text style={styles.sectionTitle}>Отзывы</Text>
                            <View style={styles.reviewsRatingSmall}>
                                <Star size={16} color={theme.colors.star} fill={theme.colors.star} />
                                <Text style={styles.reviewsRatingText}> {rating}</Text>
                                <Text style={styles.reviewsRatingCount}> ({reviewsCount} оценок)</Text>
                            </View>
                        </View>
                        {reviews.length > 0 ? (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                {reviews.slice(0, 5).map((r, i) => (
                                    <View key={`review-${r.id}-${i}`} style={styles.reviewCard}>
                                        <View style={styles.reviewCardHeader}>
                                            <View style={styles.reviewAvatar}>
                                                <Text style={styles.reviewAvatarText}>
                                                    {(normalizeDisplayName(r.user_name) || 'Г').charAt(0)}
                                                </Text>
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={styles.reviewAuthor}>{normalizeDisplayName(r.user_name) || 'Гость'}</Text>
                                                <Text style={styles.reviewDate}>
                                                    {r.created_at
                                                        ? new Date(r.created_at).toLocaleDateString('ru-RU', { month: 'short', year: 'numeric' })
                                                        : ''}
                                                </Text>
                                            </View>
                                            <Text style={styles.reviewCounter}>{i + 1}/{reviews.length}</Text>
                                        </View>
                                        <View style={styles.reviewStarsRow}>
                                            {[1, 2, 3, 4, 5].map((n) => (
                                                <Star
                                                    key={n}
                                                    size={14}
                                                    color={n <= (r.rating ?? 5) ? theme.colors.star : '#D1D5DB'}
                                                    fill={n <= (r.rating ?? 5) ? theme.colors.star : 'transparent'}
                                                />
                                            ))}
                                        </View>
                                        <Text style={styles.reviewText} numberOfLines={3}>
                                            {r.text || ''}
                                        </Text>
                                    </View>
                                ))}
                            </ScrollView>
                        ) : (
                            <Text style={styles.noReviews}>Пока нет отзывов</Text>
                        )}
                    </View>

                    <View style={styles.divider} />

                    {/* ============ BOAT LOCATION ============ */}
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Расположение</Text>
                        {hasMapCoords ? (
                            <TouchableOpacity
                                onPress={() => setMapModalVisible(true)}
                                activeOpacity={1}
                            >
                                <AppImage
                                    uri={`https://static-maps.yandex.ru/1.x/?ll=${mapLon},${mapLat}&size=${Math.min(650, Math.max(280, Math.round(viewportWidth - 40)))},180&z=13&l=map&pt=${mapLon},${mapLat}`}
                                    style={styles.staticMap}
                                    resizeMode="cover"
                                />
                            </TouchableOpacity>
                        ) : (
                            <View style={styles.locationPlaceholder}>
                                <MapPin size={32} color={NAVY} />
                                <Text style={styles.locationCity}>—</Text>
                            </View>
                        )}
                        <View style={styles.locationAddressBlock}>
                            <MapPin size={18} color={NAVY} />
                            <Text style={styles.locationCity}>
                                {[boat.location_country, boat.location_region, boat.location_city, boat.location_address].filter(Boolean).join(', ') || '—'}
                            </Text>
                        </View>
                        {boat.location_yacht_club ? (
                            <Text style={styles.locationHint}>Яхт-клуб: {boat.location_yacht_club}</Text>
                        ) : null}
                    </View>

                    {/* Модальное окно с картой */}
                    {hasMapCoords && (
                        <Modal
                            visible={mapModalVisible}
                            animationType="fade"
                            transparent
                            onRequestClose={() => setMapModalVisible(false)}
                        >
                            <View style={styles.mapModalOverlay}>
                                <TouchableOpacity
                                    style={StyleSheet.absoluteFill}
                                    activeOpacity={1}
                                    onPress={() => setMapModalVisible(false)}
                                />
                                <View style={[styles.mapModalContent, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}>
                                    <View style={styles.mapModalHeader}>
                                        <Text style={styles.mapModalTitle}>Местоположение катера</Text>
                                        <TouchableOpacity
                                            onPress={() => setMapModalVisible(false)}
                                            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                                            style={styles.mapModalClose}
                                        >
                                            <X size={24} color={NAVY} />
                                        </TouchableOpacity>
                                    </View>
                                    {YaMap && YamapMarker && mapViewReady ? (
                                        <View style={styles.mapModalImage}>
                                            <YaMap
                                                key={`boat-map-${mapLat}-${mapLon}`}
                                                style={StyleSheet.absoluteFillObject}
                                                initialRegion={{
                                                    lat: mapLat,
                                                    lon: mapLon,
                                                    zoom: 15,
                                                }}
                                            >
                                                <YamapMarker
                                                    point={{ lat: mapLat, lon: mapLon }}
                                                    anchor={{ x: 0.5, y: 1 }}
                                                >
                                                    <MapLocationPin color={theme.colors.waveDark} />
                                                </YamapMarker>
                                            </YaMap>
                                        </View>
                                    ) : YaMap && YamapMarker ? (
                                        <View style={[styles.mapModalImage, styles.mapModalLoading]}>
                                            <ActivityIndicator size="large" color={NAVY} />
                                        </View>
                                    ) : (
                                        <AppImage
                                            uri={`https://static-maps.yandex.ru/1.x/?ll=${mapLon},${mapLat}&size=${Math.min(650, Math.max(320, Math.round(viewportWidth - 80)))},${Math.min(450, Math.max(220, Math.round((viewportHeight - insets.top - insets.bottom) * 0.5)))}&z=14&l=map&pt=${mapLon},${mapLat}`}
                                            style={styles.mapModalImage}
                                            resizeMode="cover"
                                        />
                                    )}
                                    <Text style={styles.mapModalAddress} numberOfLines={2}>
                                        {[boat.location_country, boat.location_region, boat.location_city, boat.location_address].filter(Boolean).join(', ') || '—'}
                                    </Text>
                                </View>
                            </View>
                        </Modal>
                    )}

                    <View style={styles.divider} />

                    {/* ============ OWNER ============ */}
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Владелец</Text>
                        <View style={[styles.crewCard, isTablet && styles.crewCardTablet]}>
                            <View style={styles.crewTop}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.crewName}>
                                        {user && boat.owner_id === user.id
                                            ? (user.name || user.email || 'Владелец')
                                            : (boat.owner_name || '—')}
                                    </Text>
                                    <View style={styles.crewBadgeRow}>
                                        {rating >= 4.8 && (
                                            <View style={styles.topOwnerBadge}>
                                                <Text style={styles.topOwnerIcon}>🏆</Text>
                                                <Text style={styles.topOwnerText}>Бывалый</Text>
                                            </View>
                                        )}
                                        <TouchableOpacity style={styles.crewRatingPress} onPress={openReviewsModal} activeOpacity={0.7}>
                                            <Star size={14} color={theme.colors.star} fill={theme.colors.star} />
                                            <Text style={styles.crewRating}>{rating} ({reviewsCount} оценок)</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                                <View style={styles.crewAvatar}>
                                    {boat.owner_avatar ? (
                                        <AppImage
                                            uri={getPhotoUrl(boat.owner_avatar) || boat.owner_avatar}
                                            style={styles.crewAvatarImage}
                                        />
                                    ) : (
                                        <User size={28} color={theme.colors.gray400} />
                                    )}
                                </View>
                            </View>
                            <TouchableOpacity
                                style={styles.messageBtn}
                                onPress={openChatWithOwner}
                            >
                                <Text style={styles.messageBtnText}>НАПИСАТЬ ВЛАДЕЛЬЦУ</Text>
                            </TouchableOpacity>
                        </View>
                    </View>

                    <View style={styles.divider} />

                    {/* ============ THINGS TO KNOW (rules + cancellation) ============ */}
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Важно знать</Text>
                        {hasPaymentPolicy ? (
                            <View style={{ marginTop: 0 }}>
                                <Text style={styles.subSectionTitle}>Порядок оплаты</Text>
                                <Text style={styles.bodyText}>{paymentPolicyText}</Text>
                            </View>
                        ) : null}
                        {boat.rules ? (
                            <View style={{ marginTop: hasPaymentPolicy ? 16 : 0 }}>
                                <Text style={styles.subSectionTitle}>Правила поведения на катере</Text>
                                <Text style={styles.bodyText}>
                                    {rulesExpanded ? rulesText : rulesShort}
                                </Text>
                                {rulesText.length > 160 && (
                                    <TouchableOpacity onPress={() => setRulesExpanded(!rulesExpanded)}>
                                        <Text style={styles.viewAll}>
                                            {rulesExpanded ? 'Свернуть' : 'Подробнее'}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        ) : null}
                        {hasCancellationPolicy ? (
                            <View style={{ marginTop: hasPaymentPolicy || boat.rules ? 16 : 0 }}>
                                <Text style={styles.subSectionTitle}>Условия отмены бронирования</Text>
                                <Text style={styles.bodyText}>{boat.cancellation_policy}</Text>
                            </View>
                        ) : null}
                        {!boat.rules && !hasPaymentPolicy && !hasCancellationPolicy ? (
                            <Text style={styles.bodyText}>Информация не указана.</Text>
                        ) : null}
                    </View>

                    <View style={styles.divider} />

                    {/* ============ SIMILAR BOATS ============ */}
                    {similarBoats.length > 0 && (
                        <View style={styles.section}>
                            <Text style={styles.sectionTitle}>Похожие катера</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                {similarBoats.map((sb, idx) => (
                                    <TouchableOpacity
                                        key={`sb-${sb.id}-${idx}`}
                                        style={styles.similarCard}
                                        onPress={() => navigation.push('BoatDetail', { boatId: sb.id })}
                                        activeOpacity={0.9}
                                    >
                                        <View style={styles.similarImageWrap}>
                                            <AppImage
                                                uri={getListPhotoUrl(sb.photos?.[0])}
                                                style={styles.similarImage}
                                                recyclingKey={String(sb.id)}
                                            />
                                            <TouchableOpacity
                                                style={styles.similarHeart}
                                                onPress={(e) => { e.stopPropagation(); toggleFavorite(sb); }}
                                            >
                                                <Heart
                                                    size={18}
                                                    color={isFavorite(sb.id) ? '#ef4444' : '#fff'}
                                                    fill={isFavorite(sb.id) ? '#ef4444' : 'transparent'}
                                                />
                                            </TouchableOpacity>
                                            <View style={styles.similarPriceBadge}>
                                                <Text style={styles.similarPriceText}>
                                                    от {sb.price_per_hour} ₽
                                                </Text>
                                            </View>
                                            {(sb.photos?.length || 0) > 0 && (
                                                <View style={styles.similarPhotoCount}>
                                                    <Text style={styles.similarPhotoCountText}>
                                                        1/{sb.photos.length}
                                                    </Text>
                                                </View>
                                            )}
                                        </View>
                                        <View style={styles.similarInfo}>
                                            {sb.rating >= 4.8 && (
                                                <View style={styles.topOwnerBadgeSmall}>
                                                    <Text style={{ fontSize: 10 }}>🏆</Text>
                                                    <Text style={styles.topOwnerTextSmall}>Бывалый</Text>
                                                </View>
                                            )}
                                            <View style={styles.similarTitleRow}>
                                                <Text style={styles.similarCity}>
                                                    {(sb.location_city || '').toUpperCase()}
                                                </Text>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                                                    <Star size={12} color={theme.colors.star} fill={theme.colors.star} />
                                                    <Text style={styles.similarRating}>
                                                        {sb.rating} ({sb.bookings_count ?? 0})
                                                    </Text>
                                                </View>
                                            </View>
                                            <Text style={styles.similarTitle} numberOfLines={1}>
                                                {sb.title}
                                            </Text>
                                            <Text style={styles.similarMeta}>
                                                До {sb.capacity ?? '—'} гостей
                                                {sb.captain_included ? ' • С капитаном' : ''}
                                            </Text>
                                        </View>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>
                    )}
                </View>
            </ScrollView>

            {/* ============ STICKY BOTTOM BAR ============ */}
            <View style={[styles.bottomBar, { paddingBottom: 12 + insets.bottom }]}>
                <View style={[styles.bottomBarInner, isTablet && styles.bottomBarInnerTablet]}>
                <View>
                    {(() => {
                        const activeDuration = selectedDuration || displayTiers[0]?.durationMin || 60;
                        const selectedTier = displayTiers.find((t) => t.durationMin === activeDuration);
                        const priceBudni = selectedTier ? selectedTier.price : getPrice(activeDuration);
                        const minPrice = selectedTier?.priceWeekend != null
                            ? Math.min(priceBudni, selectedTier.priceWeekend)
                            : priceBudni;
                        return (
                            <>
                                <Text style={styles.bottomPrice}>от {minPrice.toLocaleString('ru-RU')} ₽</Text>
                                <Text style={styles.bottomHours}>{formatDuration(activeDuration)}</Text>
                            </>
                        );
                    })()}
                </View>
                <TouchableOpacity style={styles.bookBtn} onPress={handleBook} activeOpacity={0.9}>
                    <Text style={styles.bookBtnText}>ЗАБРОНИРОВАТЬ</Text>
                </TouchableOpacity>
                </View>
            </View>

            {/* ============ BOOKING MODAL ============ */}
            <Modal
                visible={bookingVisible}
                animationType="slide"
                transparent
                presentationStyle="overFullScreen"
                onRequestClose={() => {
                    setBookShowTimePicker(false);
                    setBookingVisible(false);
                }}
            >
                <View style={[bk.overlay, isTabletLandscape && bk.overlayTabletLandscape]}>
                    <View style={[bk.sheet, isTabletLandscape && bk.sheetTabletLandscape, { paddingBottom: insets.bottom + 16 }]}>
                        {/* Header */}
                        <View style={bk.header}>
                            <TouchableOpacity
                                onPress={() => {
                                    setBookShowTimePicker(false);
                                    setBookingVisible(false);
                                }}
                                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                            >
                                <ChevronLeft size={24} color={NAVY} />
                            </TouchableOpacity>
                            <Text style={bk.headerTitle}>Запрос на бронирование</Text>
                            <View style={{ width: 24 }} />
                        </View>

                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={bk.scrollContent}>
                            <Text style={bk.sectionTitle}>Детали бронирования</Text>

                            {/* Duration chips — горизонтальный скролл в одну строку */}
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                nestedScrollEnabled
                                contentContainerStyle={bk.chipsRow}
                                style={bk.chipsScroll}
                            >
                                {displayTiers.map((tier) => (
                                    <TouchableOpacity
                                        key={tier.durationMin}
                                        style={[bk.chip, bookHours === tier.durationMin && bk.chipActive]}
                                        onPress={() => setBookHours(tier.durationMin)}
                                    >
                                        <Text style={[bk.chipNum, bookHours === tier.durationMin && bk.chipNumActive]}>
                                            {formatDurationCompact(tier.durationMin)}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>

                            {/* Date field */}
                            <TouchableOpacity
                                style={bk.inputField}
                                onPress={() => {
                                    setCalendarMonth(new Date(bookDate.getFullYear(), bookDate.getMonth(), 1));
                                    setBookShowDatePicker(true);
                                }}
                                activeOpacity={0.7}
                            >
                                <View>
                                    <Text style={bk.inputLabel}>Дата</Text>
                                    <Text style={bk.inputValue}>{formatBookDate(bookDate)}</Text>
                                </View>
                                <TouchableOpacity onPress={() => setBookDate(new Date())} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                                    <X size={18} color={theme.colors.gray400} />
                                </TouchableOpacity>
                            </TouchableOpacity>

                            {/* Календарь: рабочие дни — зелёные, нерабочие/занятые — красные */}
                            {bookShowDatePicker && (() => {
                                let wd = boat?.schedule_work_days;
                                if (typeof wd === 'string') try { wd = JSON.parse(wd); } catch { wd = null; }
                                const workDays = wd && typeof wd === 'object' && !wd.dates
                                    ? { mon: true, tue: true, wed: true, thu: true, fri: true, sat: true, sun: true, ...wd }
                                    : { mon: true, tue: true, wed: true, thu: true, fri: true, sat: true, sun: true };
                                const workDatesSet = wd?.dates && Array.isArray(wd.dates) ? new Set(wd.dates) : null;
                                const isWorkingDay = (d) => workDatesSet ? workDatesSet.has(toDateKey(d)) : workDays[getWeekdayKey(d)] === true;
                                const today = new Date();
                                today.setHours(0, 0, 0, 0);
                                const grid = getCalendarGrid(calendarMonth);
                                const monthTitle = calendarMonth.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
                                const prevMonth = () => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1));
                                const nextMonth = () => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1));
                                return (
                                    <Modal visible transparent animationType="fade">
                                        <View style={cal.overlay}>
                                            <View style={cal.sheet}>
                                                <View style={cal.header}>
                                                    <TouchableOpacity onPress={() => setBookShowDatePicker(false)} hitSlop={12}>
                                                        <X size={22} color={NAVY} />
                                                    </TouchableOpacity>
                                                    <Text style={cal.headerTitle}>Выберите дату</Text>
                                                    <View style={{ width: 22 }} />
                                                </View>
                                                <View style={cal.monthRow}>
                                                    <TouchableOpacity onPress={prevMonth} style={cal.arrowBtn}>
                                                        <ChevronLeft size={24} color={NAVY} />
                                                    </TouchableOpacity>
                                                    <Text style={cal.monthTitle}>{monthTitle}</Text>
                                                    <TouchableOpacity onPress={nextMonth} style={cal.arrowBtn}>
                                                        <ChevronRight size={24} color={NAVY} />
                                                    </TouchableOpacity>
                                                </View>
                                                <View style={cal.weekdayRow}>
                                                    {WEEKDAY_LABELS.map((label, i) => (
                                                        <Text key={label} style={[cal.weekdayText, (i === 5 || i === 6) && cal.weekdayWeekend]}>
                                                            {label}
                                                        </Text>
                                                    ))}
                                                </View>
                                                <View style={cal.grid}>
                                                    {grid.map(({ date, isCurrentMonth }, idx) => {
                                                        const key = toDateKey(date);
                                                        const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
                                                        const isPast = dateOnly < today;
                                                        const working = isWorkingDay(date);
                                                        const fullyBooked = fullyBookedDates.has(key);
                                                        const unavailable = !working || fullyBooked || isPast;
                                                        const selectable = isCurrentMonth && !unavailable;
                                                        const selected = sameDay(date, bookDate);
                                                        return (
                                                            <TouchableOpacity
                                                                key={idx}
                                                                style={[
                                                                    cal.dayCell,
                                                                    !isCurrentMonth && cal.dayOtherMonth,
                                                                    selectable && cal.dayAvailable,
                                                                    unavailable && isCurrentMonth && cal.dayUnavailable,
                                                                    selected && cal.daySelected,
                                                                ]}
                                                                onPress={() => {
                                                                    if (selectable) {
                                                                        setBookDate(date);
                                                                        setBookShowDatePicker(false);
                                                                    }
                                                                }}
                                                                disabled={!selectable}
                                                                activeOpacity={selectable ? 0.7 : 1}
                                                            >
                                                                <Text style={[
                                                                    cal.dayNum,
                                                                    !isCurrentMonth && cal.dayNumOther,
                                                                    selectable && cal.dayNumAvailable,
                                                                    unavailable && isCurrentMonth && cal.dayNumUnavailable,
                                                                    selected && cal.dayNumSelected,
                                                                ]}>
                                                                    {date.getDate()}
                                                                </Text>
                                                            </TouchableOpacity>
                                                        );
                                                    })}
                                                </View>
                                            </View>
                                        </View>
                                    </Modal>
                                );
                            })()}

                            {/* Start time */}
                            <TouchableOpacity
                                style={bk.inputField}
                                onPress={() => {
                                    const slots = getAvailableTimeSlotsBySchedule(boat, bookDate, bookHours);
                                    let valid = slots.includes(bookTime);
                                    if (valid && bookDate && bookTime) {
                                        const now = new Date();
                                        if (toLocalDateKey(bookDate) === toLocalDateKey(now)) {
                                            const currMin = now.getHours() * 60 + now.getMinutes();
                                            valid = slotToMinutes(bookTime) > currMin;
                                        }
                                    }
                                    setPendingTime(valid ? bookTime : null);
                                    fetchBusyIntervals(bookDate);
                                    setBookShowTimePicker(true);
                                }}
                                activeOpacity={0.7}
                            >
                                {bookTime ? (
                                    <View>
                                        <Text style={bk.inputLabel}>Время начала</Text>
                                        <Text style={bk.inputValue}>{formatBookTime(bookTime)}</Text>
                                    </View>
                                ) : (
                                    <Text style={bk.inputPlaceholder}>Время начала</Text>
                                )}
                                <Clock size={18} color={theme.colors.gray400} />
                            </TouchableOpacity>

                            {/* Выбор времени — тот же вложенный Modal, что и календарь (работает на iOS) */}
                            {bookShowTimePicker && (
                                <Modal visible transparent animationType="fade">
                                    <View style={cal.overlay}>
                                        <View style={cal.sheet}>
                                            <View style={cal.header}>
                                                <TouchableOpacity onPress={() => setBookShowTimePicker(false)} hitSlop={12}>
                                                    <X size={22} color={NAVY} />
                                                </TouchableOpacity>
                                                <Text style={cal.headerTitle}>Время начала</Text>
                                                <View style={{ width: 22 }} />
                                            </View>
                                            <View style={tp.hintInSheet}>
                                                {busySlotsLoading ? (
                                                    <ActivityIndicator size="small" color={NAVY} style={{ marginVertical: 4 }} />
                                                ) : (
                                                    <Text style={tp.hintText}>Доступное время — зелёным, недоступное — красным.</Text>
                                                )}
                                            </View>
                                            <ScrollView
                                                showsVerticalScrollIndicator={false}
                                                style={tp.slotsScroll}
                                                contentContainerStyle={tp.gridInSheet}
                                            >
                                                {TIME_SLOTS.map((slot) => {
                                                    const inSchedule = getAvailableTimeSlotsBySchedule(boat, bookDate, bookHours).includes(slot);
                                                    const now = new Date();
                                                    const isToday = bookDate && toLocalDateKey(bookDate) === toLocalDateKey(now);
                                                    const currentMinutes = now.getHours() * 60 + now.getMinutes();
                                                    const isPast = isToday && slotToMinutes(slot) <= currentMinutes;
                                                    const canStart = !isPast && inSchedule && isStartTimeValid(slot, bookHours, busyIntervals);
                                                    const isSelected = pendingTime === slot;
                                                    const disabled = !canStart;
                                                    return (
                                                        <TouchableOpacity
                                                            key={slot}
                                                            style={[
                                                                tp.slot,
                                                                isSelected && tp.slotSelected,
                                                                !canStart && tp.slotUnavailable,
                                                                canStart && !isSelected && tp.slotAvailable,
                                                            ]}
                                                            onPress={() => { if (canStart) setPendingTime(slot); }}
                                                            disabled={disabled}
                                                            activeOpacity={disabled ? 1 : 0.7}
                                                        >
                                                            <Text
                                                                style={[
                                                                    tp.slotText,
                                                                    isSelected && tp.slotTextSelected,
                                                                    !canStart && tp.slotTextUnavailable,
                                                                    canStart && !isSelected && tp.slotTextAvailable,
                                                                ]}
                                                            >
                                                                {slot}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </ScrollView>
                                            <View style={tp.footerInSheet}>
                                                <TouchableOpacity
                                                    style={[tp.applyBtn, !pendingTime && tp.applyBtnDisabled]}
                                                    onPress={() => {
                                                        setBookTime(pendingTime);
                                                        setBookShowTimePicker(false);
                                                    }}
                                                    disabled={!pendingTime}
                                                    activeOpacity={0.9}
                                                >
                                                    <Text style={tp.applyBtnText}>ПРИМЕНИТЬ</Text>
                                                </TouchableOpacity>
                                            </View>
                                        </View>
                                    </View>
                                </Modal>
                            )}

                            {/* Passengers stepper */}
                            <View style={bk.passengerRow}>
                                <TouchableOpacity
                                    style={[bk.stepBtn, bookPassengers <= 1 && bk.stepBtnDisabled]}
                                    onPress={() => setBookPassengers(Math.max(1, bookPassengers - 1))}
                                    disabled={bookPassengers <= 1}
                                >
                                    <Minus size={18} color={bookPassengers <= 1 ? '#D1D5DB' : NAVY} />
                                </TouchableOpacity>
                                <Text style={bk.passengerText}>
                                    {bookPassengers} {bookPassengers === 1 ? 'гость' : bookPassengers < 5 ? 'гостя' : 'гостей'}
                                </Text>
                                <TouchableOpacity
                                    style={bk.stepBtn}
                                    onPress={() => setBookPassengers(Math.min(Number(boat.capacity) || 20, bookPassengers + 1))}
                                    disabled={bookPassengers >= (Number(boat.capacity) || 20)}
                                >
                                    <Plus size={18} color={bookPassengers >= (Number(boat.capacity) || 20) ? '#D1D5DB' : NAVY} />
                                </TouchableOpacity>
                            </View>
                        </ScrollView>

                        {/* Bottom bar */}
                        <View style={bk.footer}>
                            <View>
                                <Text style={bk.footerPrice}>{bookPrice.toLocaleString('ru-RU')} ₽</Text>
                            </View>
                            <TouchableOpacity
                                style={[bk.submitBtn, !bookTime && bk.submitBtnDisabled]}
                                onPress={submitBooking}
                                disabled={!bookTime}
                                activeOpacity={0.9}
                            >
                                <Text style={bk.submitBtnText}>ЗАБРОНИРОВАТЬ</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Успешная отправка запроса на бронирование */}
            <Modal visible={bookingSuccessVisible} transparent animationType="fade" onRequestClose={() => setBookingSuccessVisible(false)}>
                <View style={successModal.overlay}>
                    <View style={successModal.card}>
                        <View style={successModal.iconWrap}>
                            <CheckCircle2 size={48} color={theme.colors.success} strokeWidth={2} />
                        </View>
                        <Text style={successModal.title}>Запрос отправлен</Text>
                        <Text style={successModal.message}>Владелец получит ваш запрос на бронирование.</Text>
                        <TouchableOpacity style={successModal.btn} onPress={() => setBookingSuccessVisible(false)} activeOpacity={0.85}>
                            <Text style={successModal.btnText}>Понятно</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            {/* ============ REVIEWS MODAL ============ */}
            <Modal visible={reviewsVisible} animationType="slide" transparent onRequestClose={() => setReviewsVisible(false)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Отзывы</Text>
                            <View style={styles.modalHeaderActions}>
                                {!writeReviewVisible && (
                                    <TouchableOpacity onPress={openWriteReview} style={styles.modalWriteReviewLink} activeOpacity={0.7}>
                                        <Text style={styles.modalWriteReviewLinkText}>Написать отзыв</Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity onPress={() => setReviewsVisible(false)}>
                                    <X size={24} color={NAVY} />
                                </TouchableOpacity>
                            </View>
                        </View>
                        <View style={styles.modalRating}>
                            <Star size={24} color={NAVY} fill={NAVY} />
                            <Text style={styles.modalRatingText}>{rating}</Text>
                            <Text style={styles.modalRatingCount}> · {reviewsCount} отзывов</Text>
                        </View>

                        {writeReviewVisible && (
                            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.writeReviewForm}>
                                <Text style={styles.writeReviewLabel}>Оценка</Text>
                                <View style={styles.writeReviewStars}>
                                    {[1, 2, 3, 4, 5].map((n) => (
                                        <TouchableOpacity
                                            key={n}
                                            onPress={() => setReviewRating(n)}
                                            style={styles.writeReviewStarBtn}
                                            activeOpacity={0.7}
                                        >
                                            <Star
                                                size={28}
                                                color={n <= reviewRating ? theme.colors.star : '#D1D5DB'}
                                                fill={n <= reviewRating ? theme.colors.star : 'transparent'}
                                            />
                                        </TouchableOpacity>
                                    ))}
                                </View>
                                <Text style={styles.writeReviewLabel}>Текст отзыва</Text>
                                <TextInput
                                    style={styles.writeReviewInput}
                                    placeholder="Расскажите о вашем опыте..."
                                    placeholderTextColor={theme.colors.textMuted}
                                    value={reviewText}
                                    onChangeText={setReviewText}
                                    multiline
                                    numberOfLines={4}
                                    textAlignVertical="top"
                                    maxLength={1000}
                                />
                                <View style={styles.writeReviewActions}>
                                    <TouchableOpacity
                                        style={styles.writeReviewCancelBtn}
                                        onPress={() => { setWriteReviewVisible(false); setReviewText(''); }}
                                        disabled={reviewSubmitting}
                                    >
                                        <Text style={styles.writeReviewCancelText}>Отмена</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[styles.writeReviewSubmitBtn, reviewSubmitting && styles.writeReviewSubmitDisabled]}
                                        onPress={submitReview}
                                        disabled={reviewSubmitting}
                                        activeOpacity={0.8}
                                    >
                                        {reviewSubmitting ? (
                                            <ActivityIndicator size="small" color="#fff" />
                                        ) : (
                                            <Text style={styles.writeReviewSubmitText}>Отправить</Text>
                                        )}
                                    </TouchableOpacity>
                                </View>
                            </KeyboardAvoidingView>
                        )}

                        {!writeReviewVisible && (reviewsLoading ? (
                            <ActivityIndicator style={{ paddingVertical: 48 }} color={NAVY} />
                        ) : (
                            <FlatList
                                data={reviews}
                                keyExtractor={(item) => String(item.id || Math.random())}
                                contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 }}
                                ListEmptyComponent={
                                    <Text style={styles.noReviews}>Пока нет отзывов</Text>
                                }
                                renderItem={({ item }) => (
                                    <View style={styles.modalReviewCard}>
                                        <View style={styles.reviewCardHeader}>
                                            <View style={styles.reviewAvatar}>
                                                <Text style={styles.reviewAvatarText}>
                                                    {(normalizeDisplayName(item.user_name) || 'Г').charAt(0)}
                                                </Text>
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={styles.reviewAuthor}>{normalizeDisplayName(item.user_name) || 'Гость'}</Text>
                                                <View style={styles.reviewStarsRow}>
                                                    {[1, 2, 3, 4, 5].map((n) => (
                                                        <Star
                                                            key={n}
                                                            size={14}
                                                            color={n <= (item.rating ?? 5) ? theme.colors.star : '#D1D5DB'}
                                                            fill={n <= (item.rating ?? 5) ? theme.colors.star : 'transparent'}
                                                        />
                                                    ))}
                                                </View>
                                            </View>
                                        </View>
                                        <Text style={styles.reviewText}>{item.text || ''}</Text>
                                    </View>
                                )}
                            />
                        ))}
                    </View>
                </View>
            </Modal>
        </View>
    );
}

function SpecRow({ label, value }) {
    return (
        <View style={styles.specRow}>
            <Text style={styles.specLabel}>{label}</Text>
            <Text style={styles.specValue}>{value}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    centered: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff' },
    container: { flex: 1, backgroundColor: '#fff' },

    /* Gallery */
    gallery: { position: 'relative' },
    galleryScrollContentTablet: {
        paddingHorizontal: 16,
    },
    heroImageWrap: { width, height: IMAGE_HEIGHT },
    heroImage: { width, height: IMAGE_HEIGHT },
    topNav: {
        position: 'absolute', top: 0, left: 0, right: 0,
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: 16,
    },
    navBtn: {
        width: 40, height: 40, borderRadius: 20,
        backgroundColor: 'rgba(255,255,255,0.92)',
        justifyContent: 'center', alignItems: 'center',
    },
    navRight: { flexDirection: 'row', gap: 10 },
    photoCounter: {
        position: 'absolute', bottom: 14, left: 14,
        backgroundColor: 'rgba(0,0,0,0.55)', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8,
    },
    photoCounterText: { fontSize: 13, fontFamily: theme.fonts.semiBold, color: '#fff' },
    dots: {
        position: 'absolute', bottom: 16, left: 0, right: 0,
        flexDirection: 'row', justifyContent: 'center', gap: 6,
    },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.5)' },
    dotActive: { backgroundColor: '#fff', width: 8 },
    videoBadge: {
        position: 'absolute', bottom: 14, right: 14,
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: 'rgba(0,0,0,0.55)', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8,
    },
    videoBadgeText: { fontSize: 12, fontFamily: theme.fonts.semiBold, color: '#fff' },
    videoModalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.8)',
        justifyContent: 'center',
        paddingHorizontal: 14,
    },
    videoModalCard: {
        backgroundColor: '#0b1220',
        borderRadius: 16,
        overflow: 'hidden',
    },
    videoModalHeader: {
        paddingHorizontal: 14,
        paddingVertical: 10,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255,255,255,0.12)',
    },
    videoModalTitle: {
        color: '#fff',
        fontSize: 16,
        fontFamily: theme.fonts.semiBold,
    },
    videoWebWrap: {
        width: '100%',
        aspectRatio: 16 / 9,
        backgroundColor: '#000',
    },
    videoWeb: {
        flex: 1,
        backgroundColor: '#000',
    },
    videoEmpty: {
        paddingVertical: 36,
        alignItems: 'center',
        justifyContent: 'center',
    },
    videoEmptyText: {
        color: '#cbd5e1',
        fontSize: 14,
        fontFamily: theme.fonts.regular,
    },
    videoModalFooter: {
        paddingHorizontal: 12,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    videoPager: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    videoPagerBtn: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.1)',
    },
    videoPagerText: {
        color: '#fff',
        fontSize: 14,
        fontFamily: theme.fonts.semiBold,
        minWidth: 50,
        textAlign: 'center',
    },

    /* Content */
    content: { paddingHorizontal: 20, paddingTop: 20 },
    typeLabel: { fontSize: 13, fontFamily: theme.fonts.medium, color: theme.colors.textMuted, marginBottom: 4 },
    waterSportsLabel: { fontSize: 13, fontFamily: theme.fonts.medium, color: theme.colors.textMuted, marginBottom: 4 },
    cityLabel: { fontSize: 12, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, letterSpacing: 0.5, marginBottom: 4 },
    addressLink: { color: '#0D5C5C', textDecorationLine: 'underline' },
    title: { fontSize: 22, fontFamily: theme.fonts.bold, color: NAVY, lineHeight: 28, marginBottom: 4 },
    bookingsCountTop: { fontSize: 14, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, marginBottom: 8 },
    ratingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
    ratingText: { fontSize: 15, fontFamily: theme.fonts.semiBold, color: NAVY },
    ratingCount: { fontSize: 14, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },

    /* Info grid */
    infoGrid: {
        flexDirection: 'row', flexWrap: 'wrap',
        borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 14,
        marginBottom: 24, overflow: 'hidden',
    },
    infoGridTablet: {
        width: '100%',
        maxWidth: 720,
        alignSelf: 'center',
    },
    infoCell: {
        width: '50%', paddingVertical: 18, alignItems: 'center', justifyContent: 'center', gap: 8,
    },
    infoCellBorderLeft: { borderLeftWidth: 1, borderLeftColor: '#E5E7EB' },
    infoCellBorderTop: { borderTopWidth: 1, borderTopColor: '#E5E7EB' },
    infoBadge: { paddingVertical: 3, paddingHorizontal: 10, borderRadius: 6 },
    infoBadgeText: { fontSize: 12, fontFamily: theme.fonts.bold, letterSpacing: 0.5 },
    infoCellLabel: { fontSize: 13, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, textAlign: 'center', lineHeight: 18 },

    /* Sections */
    section: { marginBottom: 8 },
    sectionTitle: { fontSize: 20, fontFamily: theme.fonts.bold, color: NAVY, marginBottom: 12 },
    subSectionTitle: { fontSize: 15, fontFamily: theme.fonts.semiBold, color: NAVY, marginBottom: 10 },
    bodyText: { fontSize: 15, fontFamily: theme.fonts.regular, color: theme.colors.gray700, lineHeight: 22 },
    viewAll: { fontSize: 15, fontFamily: theme.fonts.medium, color: NAVY, marginTop: 10 },
    viewAllBtn: {
        marginTop: 12, paddingVertical: 12, paddingHorizontal: 16,
        backgroundColor: 'rgba(27,54,93,0.08)', borderRadius: 12, borderWidth: 1.5, borderColor: NAVY,
        alignItems: 'center',
    },
    viewAllBtnTablet: {
        width: '100%',
        maxWidth: 720,
        alignSelf: 'center',
    },
    divider: { height: 1, backgroundColor: '#F3F4F6', marginVertical: 20 },

    /* Features list */
    featureRow: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6',
    },
    featureText: { fontSize: 15, fontFamily: theme.fonts.regular, color: theme.colors.gray700 },
    amenitiesGrid: { marginBottom: 8, gap: 14 },
    amenityItem: { flexDirection: 'row', alignItems: 'center' },
    amenityIconWrap: {
        width: 26, height: 26, borderRadius: 13,
        alignItems: 'center', justifyContent: 'center',
    },
    amenityItemLabel: { fontSize: 16, fontFamily: theme.fonts.regular, color: theme.colors.gray700, marginLeft: 10, flex: 1 },

    /* Collapsible */
    collapsibleHeader: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingVertical: 4, marginBottom: 8,
    },

    /* Specs */
    specsContent: { marginBottom: 8 },
    specRow: {
        flexDirection: 'row', justifyContent: 'space-between',
        paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6',
    },
    specLabel: { fontSize: 14, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },
    specValue: { fontSize: 14, fontFamily: theme.fonts.medium, color: NAVY },

    /* Booking options */
    bookingCard: {
        borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 14, overflow: 'hidden',
    },
    bookingCardTablet: {
        width: '100%',
        maxWidth: 720,
        alignSelf: 'center',
    },
    bookingCardTitle: {
        fontSize: 16, fontFamily: theme.fonts.semiBold, color: NAVY, textAlign: 'center', paddingVertical: 16,
    },
    bookingDivider: { height: 1, backgroundColor: '#E5E7EB' },
    pricingRow: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingVertical: 16, paddingHorizontal: 20,
        borderBottomWidth: 1, borderBottomColor: '#F3F4F6',
    },
    pricingRowActive: { backgroundColor: 'rgba(27,54,93,0.04)' },
    pricingHours: { fontSize: 15, fontFamily: theme.fonts.regular, color: theme.colors.gray700 },
    pricingPriceWrap: { alignItems: 'flex-end' },
    pricingPriceBudni: { fontSize: 16, fontFamily: theme.fonts.semiBold, color: '#2563EB' },
    pricingPriceBudniBase: { fontFamily: theme.fonts.bold, color: NAVY },
    pricingPriceBudniActive: { fontFamily: theme.fonts.bold, color: NAVY },
    pricingPriceBase: { fontSize: 15, fontFamily: theme.fonts.semiBold, color: NAVY },
    pricingPrice: { fontSize: 15, fontFamily: theme.fonts.semiBold, color: '#2563EB' },
    pricingPriceWeekend: { fontSize: 13, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, marginTop: 4 },
    pricingTextActive: { fontFamily: theme.fonts.bold, color: NAVY },

    /* Reviews */
    reviewsHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    reviewsRatingSmall: { flexDirection: 'row', alignItems: 'center' },
    reviewsRatingText: { fontSize: 15, fontFamily: theme.fonts.semiBold, color: NAVY },
    reviewsRatingCount: { fontSize: 13, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },
    reviewCard: {
        width: 280, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB',
        borderRadius: 14, padding: 16, marginRight: 12,
    },
    reviewCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
    reviewAvatar: {
        width: 44, height: 44, borderRadius: 22,
        backgroundColor: '#E0E7FF', justifyContent: 'center', alignItems: 'center',
    },
    reviewAvatarText: { fontSize: 18, fontFamily: theme.fonts.bold, color: NAVY },
    reviewAuthor: { fontSize: 14, fontFamily: theme.fonts.semiBold, color: NAVY },
    reviewDate: { fontSize: 12, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },
    reviewCounter: { fontSize: 12, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },
    reviewStarsRow: { flexDirection: 'row', gap: 2, marginBottom: 8 },
    reviewText: { fontSize: 14, fontFamily: theme.fonts.regular, color: theme.colors.gray700, lineHeight: 20 },
    noReviews: { fontSize: 15, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, textAlign: 'center', paddingVertical: 24 },
    writeReviewBtn: {
        marginHorizontal: 24,
        marginBottom: 16,
        paddingVertical: 14,
        backgroundColor: NAVY,
        borderRadius: 12,
        alignItems: 'center',
    },
    writeReviewBtnText: { fontSize: 16, fontFamily: theme.fonts.semiBold, color: '#fff' },
    writeReviewForm: { paddingHorizontal: 24, marginBottom: 24 },
    writeReviewLabel: { fontSize: 14, fontFamily: theme.fonts.semiBold, color: NAVY, marginBottom: 8 },
    writeReviewStars: { flexDirection: 'row', gap: 8, marginBottom: 16 },
    writeReviewStarBtn: { padding: 4 },
    writeReviewInput: {
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontSize: 15,
        fontFamily: theme.fonts.regular,
        color: theme.colors.gray700,
        minHeight: 100,
        marginBottom: 16,
    },
    writeReviewActions: { flexDirection: 'row', gap: 12 },
    writeReviewCancelBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, alignItems: 'center' },
    writeReviewCancelText: { fontSize: 16, fontFamily: theme.fonts.semiBold, color: theme.colors.gray700 },
    writeReviewSubmitBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: NAVY, alignItems: 'center' },
    writeReviewSubmitText: { fontSize: 16, fontFamily: theme.fonts.semiBold, color: '#fff' },
    writeReviewSubmitDisabled: { opacity: 0.6 },

    /* Location */
    staticMap: { width: '100%', height: 180, borderRadius: 14, marginBottom: 12 },
    mapModalOverlay: {
        flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20,
    },
    mapModalContent: {
        backgroundColor: '#fff',
        borderRadius: 16,
        overflow: 'hidden',
        width: '100%',
        height: '82%',
    },
    mapModalHeader: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#F3F4F6',
    },
    mapModalTitle: { fontSize: 18, fontFamily: theme.fonts.bold, color: NAVY },
    mapModalClose: { padding: 4 },
    mapModalImage: {
        width: '100%',
        flex: 1,
        minHeight: 320,
        marginTop: 0,
        overflow: 'hidden',
    },
    mapModalLoading: {
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#F3F4F6',
    },
    mapModalAddress: {
        fontSize: 14, fontFamily: theme.fonts.regular, color: theme.colors.gray700,
        paddingHorizontal: 20, paddingVertical: 12,
    },
    locationPlaceholder: {
        height: 180, backgroundColor: '#F3F4F6', borderRadius: 14,
        justifyContent: 'center', alignItems: 'center', gap: 8, marginBottom: 12,
    },
    locationAddressBlock: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
    locationCity: { fontSize: 16, fontFamily: theme.fonts.semiBold, color: NAVY, flex: 1 },
    locationHint: { fontSize: 13, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },

    /* Crew / owner */
    crewCard: {
        borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 14, padding: 20,
    },
    crewCardTablet: {
        width: '100%',
        maxWidth: 720,
        alignSelf: 'center',
    },
    crewTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
    crewName: { fontSize: 16, fontFamily: theme.fonts.bold, color: NAVY, marginBottom: 6 },
    crewBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    topOwnerBadge: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: '#FEF3C7',
        paddingVertical: 3, paddingHorizontal: 8, borderRadius: 6, gap: 4,
    },
    topOwnerIcon: { fontSize: 12 },
    topOwnerText: { fontSize: 11, fontFamily: theme.fonts.bold, color: '#92400E', letterSpacing: 0.5 },
    crewRatingPress: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    crewRating: { fontSize: 13, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },
    crewAvatar: {
        width: 52, height: 52, borderRadius: 26, backgroundColor: '#F3F4F6',
        justifyContent: 'center', alignItems: 'center', overflow: 'hidden',
    },
    crewAvatarImage: { width: '100%', height: '100%' },
    messageBtn: {
        borderWidth: 1.5, borderColor: NAVY, borderRadius: 12,
        paddingVertical: 14, alignItems: 'center',
    },
    messageBtnText: { fontSize: 14, fontFamily: theme.fonts.bold, color: NAVY, letterSpacing: 0.5 },

    /* Similar boats */
    similarCard: {
        width: 300, backgroundColor: '#fff', borderRadius: 14, overflow: 'hidden',
        marginRight: 14, borderWidth: 1, borderColor: '#F3F4F6',
    },
    similarImageWrap: { width: '100%', height: 180, position: 'relative' },
    similarImage: { width: '100%', height: '100%', resizeMode: 'cover' },
    similarHeart: {
        position: 'absolute', top: 10, right: 10,
        width: 34, height: 34, borderRadius: 17,
        backgroundColor: 'rgba(0,0,0,0.2)', alignItems: 'center', justifyContent: 'center',
    },
    similarPriceBadge: {
        position: 'absolute', bottom: 10, right: 10,
        backgroundColor: 'rgba(0,0,0,0.7)', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8,
    },
    similarPriceText: { fontSize: 13, fontFamily: theme.fonts.bold, color: '#fff' },
    similarPhotoCount: {
        position: 'absolute', bottom: 10, left: 10,
        backgroundColor: 'rgba(0,0,0,0.5)', paddingVertical: 3, paddingHorizontal: 7, borderRadius: 6,
    },
    similarPhotoCountText: { fontSize: 11, fontFamily: theme.fonts.semiBold, color: '#fff' },
    similarInfo: { padding: 14 },
    topOwnerBadgeSmall: {
        flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start',
        backgroundColor: '#FEF3C7', paddingVertical: 2, paddingHorizontal: 6, borderRadius: 4, gap: 3, marginBottom: 4,
    },
    topOwnerTextSmall: { fontSize: 10, fontFamily: theme.fonts.bold, color: '#92400E' },
    similarTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
    similarCity: { fontSize: 11, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, letterSpacing: 0.5 },
    similarRating: { fontSize: 12, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },
    similarTitle: { fontSize: 15, fontFamily: theme.fonts.bold, color: NAVY, marginBottom: 4 },
    similarMeta: { fontSize: 13, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },

    /* Bottom bar */
    bottomBar: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
        backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#E5E7EB',
        paddingHorizontal: 20, paddingTop: 14,
    },
    bottomBarInner: {
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    bottomBarInnerTablet: {
        maxWidth: 720,
    },
    bottomPriceLabel: { fontSize: 12, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, marginBottom: 2 },
    bottomPrice: { fontSize: 22, fontFamily: theme.fonts.bold, color: NAVY },
    bottomPriceWeekend: { fontSize: 15, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, marginTop: 4 },
    bottomHours: { fontSize: 13, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, marginTop: 6 },
    bookBtn: {
        backgroundColor: NAVY, paddingVertical: 16, paddingHorizontal: 28, borderRadius: 12,
    },
    bookBtnText: { fontSize: 14, fontFamily: theme.fonts.bold, color: '#fff', letterSpacing: 0.5 },

    /* Reviews modal */
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    modalSheet: {
        backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '80%',
    },
    modalHeader: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: 24, paddingTop: 20, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6',
    },
    modalTitle: { fontSize: 20, fontFamily: theme.fonts.bold, color: NAVY },
    modalHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    modalWriteReviewLink: { paddingVertical: 8, paddingHorizontal: 4 },
    modalWriteReviewLinkText: { fontSize: 15, fontFamily: theme.fonts.semiBold, color: NAVY },
    modalRating: {
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 24, paddingVertical: 14,
    },
    modalRatingText: { fontSize: 22, fontFamily: theme.fonts.bold, color: NAVY, marginLeft: 8 },
    modalRatingCount: { fontSize: 14, fontFamily: theme.fonts.regular, color: theme.colors.textMuted },
    modalReviewCard: {
        backgroundColor: '#F9FAFB', borderRadius: 14, padding: 16, marginBottom: 12,
    },
});

const fsGalleryStyles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.96)',
        justifyContent: 'center',
    },
    closeBtn: {
        position: 'absolute',
        top: 16,
        right: 16,
        zIndex: 10,
        padding: 8,
    },
    slide: {
        width,
        height: height - 120,
        justifyContent: 'center',
        alignItems: 'center',
    },
    fullImage: {
        width,
        height: height - 120,
    },
    navBtn: {
        position: 'absolute',
        top: '50%',
        marginTop: -30,
        padding: 12,
        zIndex: 10,
    },
    navLeft: { left: 8 },
    navRight: { right: 8 },
    counter: {
        position: 'absolute',
        bottom: 24,
        left: 0,
        right: 0,
        alignItems: 'center',
        zIndex: 10,
    },
    counterText: {
        fontSize: 16,
        fontFamily: theme.fonts.semiBold,
        color: '#fff',
        backgroundColor: 'rgba(0,0,0,0.5)',
        paddingVertical: 8,
        paddingHorizontal: 16,
        borderRadius: 8,
    },
});

const bk = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    overlayTabletLandscape: { justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 16 },
    sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '95%' },
    sheetTabletLandscape: {
        width: '100%',
        maxWidth: 760,
        alignSelf: 'center',
        borderRadius: 20,
        maxHeight: '90%',
    },
    header: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16,
        borderBottomWidth: 1, borderBottomColor: '#F3F4F6',
    },
    headerTitle: { fontSize: 18, fontFamily: theme.fonts.bold, color: NAVY },
    scrollContent: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 16 },
    sectionTitle: { fontSize: 18, fontFamily: theme.fonts.bold, color: NAVY, marginBottom: 20 },

    inputField: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12,
        paddingVertical: 14, paddingHorizontal: 16, marginBottom: 14,
    },
    inputLabel: { fontSize: 12, fontFamily: theme.fonts.regular, color: theme.colors.textMuted, marginBottom: 2 },
    inputValue: { fontSize: 16, fontFamily: theme.fonts.semiBold, color: NAVY },
    inputPlaceholder: { fontSize: 16, fontFamily: theme.fonts.regular, color: theme.colors.gray400 },

    iosPickerWrap: { marginBottom: 14 },
    iosPickerDone: { fontSize: 16, fontFamily: theme.fonts.semiBold, color: NAVY, textAlign: 'right', paddingTop: 8 },

    chipsRow: { flexDirection: 'row', gap: 10, marginBottom: 20, marginTop: 4, paddingRight: 16, flexGrow: 0 },
    chipsScroll: { flexGrow: 0, flexShrink: 0 },
    chip: {
        minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingVertical: 14, paddingHorizontal: 12,
        borderWidth: 1.5, borderColor: '#E5E7EB', borderRadius: 12, flexShrink: 0,
    },
    chipActive: { borderColor: NAVY, backgroundColor: 'rgba(27,54,93,0.06)' },
    chipNum: { fontSize: 18, fontFamily: theme.fonts.semiBold, color: theme.colors.gray400 },
    chipNumActive: { color: NAVY, fontFamily: theme.fonts.bold },
    chipLabel: { fontSize: 12, fontFamily: theme.fonts.regular, color: theme.colors.gray400, marginTop: 2 },
    chipLabelActive: { color: NAVY },

    passengerRow: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16,
    },
    stepBtn: {
        width: 52, height: 52, borderRadius: 12,
        borderWidth: 1.5, borderColor: '#E5E7EB',
        alignItems: 'center', justifyContent: 'center',
    },
    stepBtnDisabled: { borderColor: '#F3F4F6' },
    passengerText: { fontSize: 17, fontFamily: theme.fonts.semiBold, color: NAVY },

    footer: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: 24, paddingTop: 14,
        borderTopWidth: 1, borderTopColor: '#F3F4F6',
    },
    footerPrice: { fontSize: 22, fontFamily: theme.fonts.bold, color: NAVY },
    submitBtn: { backgroundColor: NAVY, paddingVertical: 16, paddingHorizontal: 24, borderRadius: 12 },
    submitBtnDisabled: { opacity: 0.5 },
    submitBtnText: { fontSize: 14, fontFamily: theme.fonts.bold, color: '#fff', letterSpacing: 0.5 },
});

const tp = StyleSheet.create({
    hintInSheet: {
        backgroundColor: '#F0F4FA',
        borderRadius: 10,
        paddingVertical: 10,
        paddingHorizontal: 16,
        marginBottom: 12,
    },
    hintText: { fontSize: 13, fontFamily: theme.fonts.regular, color: '#5B6A82', textAlign: 'center' },
    slotsScroll: { maxHeight: 360 },
    gridInSheet: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        paddingBottom: 8,
        justifyContent: 'space-between',
    },
    slot: {
        width: '48%', paddingVertical: 14, borderRadius: 10,
        borderWidth: 1.2, borderColor: '#E0E4EA', marginBottom: 10,
        alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff',
    },
    slotSelected: { backgroundColor: '#E8EDF5', borderColor: NAVY },
    slotUnavailable: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' },
    slotAvailable: { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' },
    slotText: { fontSize: 15, fontFamily: theme.fonts.medium, color: NAVY },
    slotTextSelected: { fontFamily: theme.fonts.bold, color: NAVY },
    slotTextUnavailable: { color: '#DC2626', textDecorationLine: 'line-through' },
    slotTextAvailable: { color: '#047857', fontFamily: theme.fonts.semiBold },
    footerInSheet: { paddingTop: 8 },
    applyBtn: {
        backgroundColor: NAVY, borderRadius: 12, paddingVertical: 16,
        alignItems: 'center',
    },
    applyBtnDisabled: { opacity: 0.4 },
    applyBtnText: { fontSize: 15, fontFamily: theme.fonts.bold, color: '#fff', letterSpacing: 0.5 },
});

const cal = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center', padding: 20 },
    sheet: {
        width: '100%', maxWidth: 400,
        backgroundColor: '#fff', borderRadius: 20, paddingBottom: 24, paddingHorizontal: 20,
    },
    header: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#E5E7EB',
    },
    headerTitle: { fontSize: 18, fontFamily: theme.fonts.bold, color: NAVY },
    monthRow: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingVertical: 20,
    },
    arrowBtn: { padding: 8 },
    monthTitle: { fontSize: 20, fontFamily: theme.fonts.bold, color: NAVY, textTransform: 'capitalize' },
    weekdayRow: {
        flexDirection: 'row', marginBottom: 8,
    },
    weekdayText: {
        flex: 1, textAlign: 'center', fontSize: 13, fontFamily: theme.fonts.medium, color: theme.colors.gray500,
    },
    weekdayWeekend: { color: theme.colors.primary },
    grid: {
        flexDirection: 'row', flexWrap: 'wrap',
    },
    dayCell: {
        width: '14.28%', aspectRatio: 1, justifyContent: 'center', alignItems: 'center', marginVertical: 2,
    },
    dayOtherMonth: { opacity: 0.35 },
    dayAvailable: { backgroundColor: '#ECFDF5' },
    dayUnavailable: { backgroundColor: '#FEF2F2' },
    daySelected: { backgroundColor: NAVY, borderRadius: 999 },
    dayNum: { fontSize: 16, fontFamily: theme.fonts.medium, color: NAVY },
    dayNumOther: { color: theme.colors.gray400 },
    dayNumAvailable: { color: theme.colors.success },
    dayNumUnavailable: { color: theme.colors.error },
    dayNumSelected: { color: '#fff', fontFamily: theme.fonts.bold },
});

const successModal = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(15,35,65,0.35)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: theme.spacing.lg,
    },
    card: {
        width: '100%',
        maxWidth: 340,
        backgroundColor: theme.colors.background,
        borderRadius: theme.borderRadius.xl,
        paddingVertical: theme.spacing.xl,
        paddingHorizontal: theme.spacing.lg,
        alignItems: 'center',
        ...theme.shadows.card,
    },
    iconWrap: {
        marginBottom: theme.spacing.md,
    },
    title: {
        ...theme.typography.h3,
        color: NAVY,
        marginBottom: theme.spacing.sm,
        textAlign: 'center',
    },
    message: {
        ...theme.typography.bodySm,
        color: theme.colors.textMuted,
        textAlign: 'center',
        marginBottom: theme.spacing.lg,
        paddingHorizontal: theme.spacing.sm,
    },
    btn: {
        backgroundColor: NAVY,
        paddingVertical: theme.spacing.md,
        paddingHorizontal: theme.spacing.xl,
        borderRadius: theme.borderRadius.md,
        minWidth: 160,
        alignItems: 'center',
    },
    btnText: {
        fontSize: 16,
        fontFamily: theme.fonts.semiBold,
        color: '#fff',
    },
});
