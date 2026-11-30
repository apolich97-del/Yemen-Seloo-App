import type { AppSettings, Order, OrderStatus } from '../types/seloo';

export type TrackingScope = 'all' | 'international' | 'domestic';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface ShipmentCheckpoint {
  id: string;
  scope: 'international' | 'domestic';
  titleAr: string;
  locationLabel: string;
  status: 'completed' | 'current' | 'upcoming' | 'cancelled';
  coords: LatLngPoint;
  timestamp?: string;
  etaAr: string;
  carrierAr: string;
  trackingRef: string;
  detailsAr: string;
  isLiveLocation?: boolean;
}

export interface ShipmentTrackingSummary {
  checkpoints: ShipmentCheckpoint[];
  currentCheckpoint: ShipmentCheckpoint;
  progressPercent: number;
  internationalRef: string;
  domesticRef: string;
  originLabel: string;
  destinationLabel: string;
  estimatedWindowAr: string;
  phaseBadgeAr: string;
}

const YEMEN_CITY_COORDS: Array<{ keywords: string[]; label: string; coords: LatLngPoint }> = [
  { keywords: ['صنعاء', 'sanaa', "sana'a", 'أمانة العاصمة'], label: 'صنعاء', coords: { lat: 15.3694, lng: 44.191 } },
  { keywords: ['عدن', 'aden'], label: 'عدن', coords: { lat: 12.7855, lng: 45.0187 } },
  { keywords: ['تعز', 'taiz', 'taizz'], label: 'تعز', coords: { lat: 13.5776, lng: 44.0178 } },
  { keywords: ['الحديدة', 'hodeidah', 'hudaydah'], label: 'الحديدة', coords: { lat: 14.7979, lng: 42.953 } },
  { keywords: ['المكلا', 'حضرموت', 'mukalla', 'hadramout', 'hadhramaut'], label: 'المكلا — حضرموت', coords: { lat: 14.5425, lng: 49.1242 } },
  { keywords: ['سيئون', 'seiyun'], label: 'سيئون — حضرموت', coords: { lat: 15.9431, lng: 48.7872 } },
  { keywords: ['إب', 'اب', 'ibb'], label: 'إب', coords: { lat: 13.9759, lng: 44.1709 } },
  { keywords: ['ذمار', 'dhamar'], label: 'ذمار', coords: { lat: 14.5427, lng: 44.4051 } },
  { keywords: ['مأرب', 'مارب', 'marib'], label: 'مأرب', coords: { lat: 15.4622, lng: 45.3258 } },
  { keywords: ['البيضاء', 'bayda'], label: 'البيضاء', coords: { lat: 13.9852, lng: 45.5727 } },
  { keywords: ['الضالع', 'dhale', 'dali'], label: 'الضالع', coords: { lat: 13.6957, lng: 44.7314 } },
  { keywords: ['لحج', 'lahij', 'lahj'], label: 'لحج', coords: { lat: 13.0567, lng: 44.8819 } },
  { keywords: ['أبين', 'ابين', 'abyan', 'زنجبار'], label: 'أبين', coords: { lat: 13.1287, lng: 45.3807 } },
  { keywords: ['شبوة', 'shabwah', 'عتق'], label: 'عتق — شبوة', coords: { lat: 14.5377, lng: 46.8319 } },
  { keywords: ['المهرة', 'الغيضة', 'mahrah'], label: 'الغيضة — المهرة', coords: { lat: 16.2079, lng: 52.176 } },
  { keywords: ['حجة', 'hajjah'], label: 'حجة', coords: { lat: 15.6917, lng: 43.6058 } },
  { keywords: ['عمران', 'amran'], label: 'عمران', coords: { lat: 15.6594, lng: 43.9439 } },
  { keywords: ['صعدة', 'saada'], label: 'صعدة', coords: { lat: 16.9402, lng: 43.7639 } },
  { keywords: ['المحويت', 'mahwit'], label: 'المحويت', coords: { lat: 15.4701, lng: 43.5448 } },
  { keywords: ['ريمة', 'raymah'], label: 'ريمة', coords: { lat: 14.6277, lng: 43.7142 } },
];

export function resolveYemenCityCoords(cityName?: string, fallbackCurrency?: string): LatLngPoint {
  const normalized = (cityName || '').trim().toLowerCase();
  for (const entry of YEMEN_CITY_COORDS) {
    if (entry.keywords.some((k) => normalized.includes(k))) {
      return entry.coords;
    }
  }
  return fallbackCurrency === 'south'
    ? { lat: 12.7855, lng: 45.0187 }
    : { lat: 15.3694, lng: 44.191 };
}

function deterministicOffset(seedText: string, scaleDeg: number): LatLngPoint {
  let hash = 0;
  for (let i = 0; i < seedText.length; i += 1) {
    hash = (hash * 31 + seedText.charCodeAt(i)) | 0;
  }
  const angle = ((Math.abs(hash) % 360) * Math.PI) / 180;
  const dist = (0.35 + ((Math.abs(hash >> 4) % 65) / 100)) * scaleDeg;
  return {
    lat: Math.sin(angle) * dist,
    lng: Math.cos(angle) * dist,
  };
}

function interpolatePoint(a: LatLngPoint, b: LatLngPoint, ratio: number): LatLngPoint {
  return {
    lat: a.lat + (b.lat - a.lat) * ratio,
    lng: a.lng + (b.lng - a.lng) * ratio,
  };
}

function getTimelineTimestamp(order: Order, statuses: OrderStatus[]): string | undefined {
  for (let i = order.timeline.length - 1; i >= 0; i -= 1) {
    if (statuses.includes(order.timeline[i].status)) {
      return order.timeline[i].at;
    }
  }
  return undefined;
}

export function buildShipmentTrackingSummary(
  order: Order,
  settings: AppSettings,
  geocodedDestination?: LatLngPoint | null,
): ShipmentTrackingSummary {
  const cleanOrderCode = order.orderNo.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const internationalRef =
    order.trackingNo && order.trackingNo.trim()
      ? order.trackingNo.trim()
      : `INTL-SHN-${cleanOrderCode || order.id.slice(-6).toUpperCase()}`;

  const domesticRef =
    order.deliveryWaybill?.waybillNo ||
    order.shippingWaybill?.waybillNo ||
    `YE-${cleanOrderCode || order.id.slice(-6).toUpperCase()}`;

  const govName = order.shippingWaybill?.governorate || order.address.city || 'صنعاء';
  const govHubCoords = resolveYemenCityCoords(govName, order.currency);
  const districtOffset = deterministicOffset(
    `${order.address.city}-${order.address.district}-${order.address.line}-${order.id}`,
    0.022,
  );
  const destinationCoords: LatLngPoint = geocodedDestination || {
    lat: govHubCoords.lat + districtOffset.lat,
    lng: govHubCoords.lng + districtOffset.lng,
  };

  // HQ inside Yemen is Taiz company hub (13.5776, 44.0178)
  const taizHqCoords: LatLngPoint = { lat: 13.5776, lng: 44.0178 };

  // Full 7-stage route coordinates:
  // 1) SHEIN China Warehouses (Guangzhou/Shenzhen)
  // 2) China Airport (Guangzhou Baiyun Cargo)
  // 3) UAE Warehouses (Dubai/Jebel Ali)
  // 4) Saudi Customs (Al-Batha Border Customs)
  // 5) Riyadh Warehouses
  // 6) Jeddah Warehouses
  // 7) Yemen Taiz Company HQ -> Governorate Hub -> Courier -> Customer
  const sheinChinaCoords: LatLngPoint = { lat: 23.1291, lng: 113.2644 };
  const chinaAirportCoords: LatLngPoint = { lat: 23.3924, lng: 113.2988 };
  const uaeWarehouseCoords: LatLngPoint = { lat: 25.0657, lng: 55.1713 };
  const saudiCustomsCoords: LatLngPoint = { lat: 24.1325, lng: 51.5917 };
  const riyadhWarehouseCoords: LatLngPoint = { lat: 24.7136, lng: 46.6753 };
  const jeddahWarehouseCoords: LatLngPoint = { lat: 21.4858, lng: 39.1925 };

  const normalizedStage =
    order.shippingStage === 'china_warehouse' ? 'china_airport' : order.shippingStage;

  let currentIndex = 0;
  let progressPercent = 10;
  let phaseBadgeAr = '1. قيد التجهيز — مستودعات شي إن (الصين)';

  if (order.status === 'cancelled') {
    currentIndex = 0;
    progressPercent = 0;
    phaseBadgeAr = 'طلب ملغي — متوقف عن الشحن';
  } else if (order.status === 'unpaid' || order.status === 'verifying') {
    currentIndex = 0;
    progressPercent = order.status === 'unpaid' ? 8 : 14;
    phaseBadgeAr =
      order.status === 'unpaid'
        ? 'بانتظار الدفع لتأكيد الحجز الدولي'
        : 'جاري مراجعة الحوالة لتأكيد التجهيز';
  } else if (order.status === 'delivered' || normalizedStage === 'delivered') {
    currentIndex = 9;
    progressPercent = 100;
    phaseBadgeAr = '9. تم التسليم بنجاح وتوقيع العميل';
  } else if (order.status === 'outForDelivery' || normalizedStage === 'out_for_delivery') {
    currentIndex = 8;
    progressPercent = 92;
    phaseBadgeAr = '8. مع المندوب للتوصيل 🛵';
  } else if (normalizedStage === 'yemen_arrival') {
    currentIndex = order.shippingWaybill ? 7 : 6;
    progressPercent = order.shippingWaybill ? 85 : 78;
    phaseBadgeAr = order.shippingWaybill
      ? `7. مقر الشركة بتعز — شحن داخلي عبر ${order.shippingWaybill.transportCompany}`
      : '7. وصل اليمن — مقر الشركة في تعز 🇾🇪';
  } else if (normalizedStage === 'jeddah_warehouse') {
    currentIndex = 5;
    progressPercent = 68;
    phaseBadgeAr = '6. مستودعات جدة — الاستعداد للانطلاق لليمن';
  } else if (normalizedStage === 'riyadh_warehouse') {
    currentIndex = 4;
    progressPercent = 58;
    phaseBadgeAr = '5. قيد مستودعات الرياض 🇸🇦';
  } else if (normalizedStage === 'saudi_customs') {
    currentIndex = 3;
    progressPercent = 48;
    phaseBadgeAr = '4. جمارك السعودية — إجراءات العبور';
  } else if (normalizedStage === 'uae_transit') {
    currentIndex = 2;
    progressPercent = 38;
    phaseBadgeAr = '3. قيد التجهيز — مستودعات الإمارات 🇦🇪';
  } else if (normalizedStage === 'china_airport' || order.status === 'shipped') {
    currentIndex = order.shippingWaybill ? 7 : 1;
    progressPercent = order.shippingWaybill ? 82 : 28;
    phaseBadgeAr = order.shippingWaybill
      ? `شحن داخلي عبر ${order.shippingWaybill.transportCompany}`
      : '2. تم الشحن — المطار في الصين ✈️';
  } else if (order.status === 'processing' && (!normalizedStage || normalizedStage === 'preparing')) {
    currentIndex = 0;
    progressPercent = 20;
    phaseBadgeAr = '1. قيد التجهيز — مستودعات شي إن (الصين)';
  }

  const rawSteps: Array<Omit<ShipmentCheckpoint, 'status'>> = [
    {
      id: 'intl_shein_china',
      scope: 'international',
      titleAr: 'قيد التجهيز — مستودعات شي إن (الصين) 🇨🇳',
      locationLabel: 'مستودعات شي إن — غوانغجو / شينزن، الصين',
      coords: sheinChinaCoords,
      timestamp: getTimelineTimestamp(order, ['unpaid', 'verifying', 'processing']) || order.createdAt,
      etaAr: 'اليوم 1–3',
      carrierAr: 'SHEIN Fulfilment China',
      trackingRef: internationalRef,
      detailsAr: `شراء وتجميع وفحص ${order.items.length} أصناف (${order.items.reduce((s, i) => s + i.qty, 0)} قطعة) داخل مستودعات شي إن.`,
    },
    {
      id: 'intl_china_airport',
      scope: 'international',
      titleAr: 'تم الشحن — المطار في الصين ✈️',
      locationLabel: 'مطار الشحن الجوي الدولي — الصين',
      coords: chinaAirportCoords,
      timestamp: getTimelineTimestamp(order, ['processing', 'shipped']),
      etaAr: 'اليوم 4–5',
      carrierAr: 'Air Cargo Express',
      trackingRef: internationalRef,
      detailsAr: 'مغادرة الطرد عبر المطار في الصين على رحلة الشحن الدولي المتجهة إلى الإمارات.',
    },
    {
      id: 'intl_uae_warehouse',
      scope: 'international',
      titleAr: 'قيد التجهيز — مستودعات الإمارات 🇦🇪',
      locationLabel: 'مستودعات الترانزيت الدولية — دبي، الإمارات',
      coords: uaeWarehouseCoords,
      timestamp: getTimelineTimestamp(order, ['shipped']),
      etaAr: 'اليوم 6–8',
      carrierAr: 'يمن سيلو إكسبرس — الإمارات',
      trackingRef: internationalRef,
      detailsAr: 'استلام الطرد في مستودعات الإمارات وتجهيز ملف العبور البري نحو المملكة العربية السعودية.',
    },
    {
      id: 'intl_saudi_customs',
      scope: 'international',
      titleAr: 'جمارك السعودية 🇸🇦',
      locationLabel: 'منفذ الجمارك السعودية',
      coords: saudiCustomsCoords,
      timestamp: getTimelineTimestamp(order, ['shipped']),
      etaAr: 'اليوم 9–11',
      carrierAr: 'التخليص الجمركي العابر',
      trackingRef: internationalRef,
      detailsAr: 'إجراءات الفحص والفسح الجمركي السعودي للشحنة قبل دخولها مستودعات المملكة.',
    },
    {
      id: 'intl_riyadh_warehouse',
      scope: 'international',
      titleAr: 'قيد مستودعات الرياض 🇸🇦',
      locationLabel: 'مستودعات الفرز اللوجستي — الرياض',
      coords: riyadhWarehouseCoords,
      timestamp: getTimelineTimestamp(order, ['shipped']),
      etaAr: 'اليوم 11–13',
      carrierAr: 'خط الرياض — جدة السريع',
      trackingRef: internationalRef,
      detailsAr: 'استلام وفرز الشحنة في مستودعات الرياض وإعادة إرسالها نحو محطة جدة.',
    },
    {
      id: 'intl_jeddah_warehouse',
      scope: 'international',
      titleAr: 'مستودعات جدة 🇸🇦',
      locationLabel: 'مستودعات التصدير البري — جدة',
      coords: jeddahWarehouseCoords,
      timestamp: getTimelineTimestamp(order, ['shipped']),
      etaAr: 'اليوم 13–15',
      carrierAr: 'خط جدة — تعز البري',
      trackingRef: internationalRef,
      detailsAr: 'تجميع وتجهيز الشحنة في مستودعات جدة للانطلاق إلى اليمن — مقر الشركة في تعز.',
    },
    {
      id: 'dom_taiz_hq',
      scope: 'domestic',
      titleAr: 'الشحن لليمن — مقر الشركة في تعز 🇾🇪',
      locationLabel: 'تعز — مقر شركة يمن سيلو الرئيسي',
      coords: taizHqCoords,
      timestamp: order.shippingWaybill?.issuedAt || getTimelineTimestamp(order, ['shipped']),
      etaAr: 'اليوم 15–17',
      carrierAr: settings.companyNameAr,
      trackingRef: domesticRef,
      detailsAr: 'وصول الشحنة لمقر شركة يمن سيلو في تعز ومطابقتها وتغليفها للتوزيع داخل المحافظات.',
    },
    {
      id: 'dom_governorate',
      scope: 'domestic',
      titleAr: order.shippingWaybill
        ? `نقل المحافظات (${order.shippingWaybill.transportCompany})`
        : `محطة محافظة ${govName}`,
      locationLabel: `${govName} — مكتب استلام ونقل الطرود`,
      coords: govHubCoords,
      timestamp: order.shippingWaybill?.issuedAt,
      etaAr: `اليوم ${Math.max(15, order.deliveryMinDays - 1)}–${order.deliveryMaxDays}`,
      carrierAr: order.shippingWaybill?.transportCompany || 'أسطول النقل الداخلي',
      trackingRef: order.shippingWaybill?.waybillNo || domesticRef,
      detailsAr: order.shippingWaybill
        ? `صادرة من مقر تعز باسم المستلم: ${order.shippingWaybill.receiverName} · بوليصة ${order.shippingWaybill.waybillNo}.`
        : `تحويل الشحنة من مقر تعز إلى مكتب التوزيع في محافظة ${govName}.`,
    },
    {
      id: 'dom_courier_live',
      scope: 'domestic',
      titleAr: 'مسار المندوب الميداني (مباشر)',
      locationLabel: `${order.address.city} — باتجاه ${order.address.district}`,
      coords: interpolatePoint(govHubCoords, destinationCoords, 0.58),
      timestamp: order.deliveryWaybill?.dispatchedAt || getTimelineTimestamp(order, ['outForDelivery']),
      etaAr: 'اليوم — جاري التوصيل',
      carrierAr:
        order.deliveryWaybill?.courierName ||
        order.courierName ||
        'مندوب يمن سيلو الميداني',
      trackingRef: order.deliveryWaybill?.waybillNo || domesticRef,
      detailsAr:
        order.status === 'outForDelivery'
          ? 'المندوب في طريقه الآن إلى موقعك لتسليم الطلب وتوثيق الاستلام.'
          : 'نقطة انطلاق المندوب الميداني عند خروج الشحنة للتسليم المباشر.',
    },
    {
      id: 'dom_destination',
      scope: 'domestic',
      titleAr: 'عنوان التسليم النهائي للعميل',
      locationLabel: `${order.address.city}، ${order.address.district} — ${order.address.line}`,
      coords: destinationCoords,
      timestamp:
        order.deliveryWaybill?.deliveredAt || getTimelineTimestamp(order, ['delivered']),
      etaAr: `${order.deliveryMinDays}–${order.deliveryMaxDays} يوماً`,
      carrierAr:
        order.deliveryWaybill?.courierName ||
        order.courierName ||
        'التسليم اليدوي الموثّق',
      trackingRef: order.deliveryWaybill?.waybillNo || domesticRef,
      detailsAr:
        order.status === 'delivered'
          ? `تم التسليم والتوثيق للمستلم: ${order.deliveryWaybill?.recipientSignedName || order.address.receiverName}.`
          : `نقطة الوصول النهائية: ${order.address.receiverName} (${order.address.phone}).`,
    },
  ];

  const checkpoints: ShipmentCheckpoint[] = rawSteps.map((step, idx) => {
    if (order.status === 'cancelled') {
      return { ...step, status: 'cancelled' };
    }
    const status: ShipmentCheckpoint['status'] =
      order.status === 'delivered'
        ? 'completed'
        : idx < currentIndex
        ? 'completed'
        : idx === currentIndex
        ? 'current'
        : 'upcoming';

    return {
      ...step,
      status,
      isLiveLocation:
        (order.status === 'delivered' && idx === rawSteps.length - 1) ||
        (order.status !== 'delivered' && idx === currentIndex),
    };
  });

  const currentCheckpoint =
    checkpoints.find((c) => c.isLiveLocation) ||
    checkpoints[currentIndex] ||
    checkpoints[0];

  return {
    checkpoints,
    currentCheckpoint,
    progressPercent,
    internationalRef,
    domesticRef,
    originLabel: 'مستودع التصدير الدولي (SHEIN)',
    destinationLabel: `${order.address.city} — ${order.address.district}`,
    estimatedWindowAr: `${order.deliveryMinDays}–${order.deliveryMaxDays} يوماً`,
    phaseBadgeAr,
  };
}
