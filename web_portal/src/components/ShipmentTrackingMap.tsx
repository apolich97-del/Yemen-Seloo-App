import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Globe2,
  ImageIcon,
  Loader2,
  MapPin,
  Navigation,
  Package,
  Plane,
  Truck,
  X,
} from 'lucide-react';
import {
  formatDateAr,
  sanitizeExternalUrl,
  sanitizeImageUrl,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import {
  buildShipmentTrackingSummary,
  type LatLngPoint,
  type ShipmentCheckpoint,
  type TrackingScope,
} from '../services/shipmentTrackingService';
import type { AppSettings, Order } from '../types/seloo';

interface ShipmentTrackingMapProps {
  order: Order;
  settings: AppSettings;
}

function getMarkerPalette(
  cp: ShipmentCheckpoint,
  themePalette: ReturnType<typeof T.forTheme>,
): {
  background: string;
  borderColor: string;
  glyphColor: string;
  scale: number;
} {
  if (cp.status === 'cancelled') {
    return {
      background: themePalette.cancelledGray,
      borderColor: themePalette.cancelledBorder,
      glyphColor: themePalette.white,
      scale: 0.95,
    };
  }
  if (cp.isLiveLocation) {
    return {
      background: themePalette.liveGreen,
      borderColor: themePalette.liveGreenBorder,
      glyphColor: themePalette.white,
      scale: 1.25,
    };
  }
  if (cp.status === 'completed') {
    return {
      background: themePalette.brand,
      borderColor: themePalette.brandDeep,
      glyphColor: themePalette.white,
      scale: 1.0,
    };
  }
  return {
    background: themePalette.subtle,
    borderColor: themePalette.subtleStrong,
    glyphColor: themePalette.inkSoft,
    scale: 0.9,
  };
}

interface RouteOverlayControllerProps {
  checkpoints: ShipmentCheckpoint[];
  visibleCheckpoints: ShipmentCheckpoint[];
  currentCheckpoint: ShipmentCheckpoint;
  selectedCheckpointId: string | null;
  scope: TrackingScope;
  focusTrigger: number;
  orderCity: string;
  orderDistrict: string;
  onGeocodeResolved: (coords: LatLngPoint | null) => void;
}

const RouteOverlayController: React.FC<RouteOverlayControllerProps> = ({
  checkpoints,
  visibleCheckpoints,
  currentCheckpoint,
  selectedCheckpointId,
  scope,
  focusTrigger,
  orderCity,
  orderDistrict,
  onGeocodeResolved,
}) => {
  const { theme } = useSeloo();
  const themePalette = T.forTheme(theme);
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');
  const placesLib = useMapsLibrary('places');

  // Optional Places API (New) destination lookup restricted to Yemen (no CORS fetch!)
  useEffect(() => {
    let active = true;
    const query = [orderDistrict, orderCity, 'اليمن'].filter(Boolean).join('، ');
    if (!placesLib || !query) return;

    const runLookup = async () => {
      try {
        const PlaceClass = placesLib.Place as unknown as {
          searchByText?: (req: Record<string, unknown>) => Promise<{
            places?: Array<{ location?: google.maps.LatLng }>;
          }>;
        };
        if (typeof PlaceClass?.searchByText !== 'function') return;

        const { places } = await PlaceClass.searchByText({
          textQuery: query,
          fields: ['location', 'displayName'],
          region: 'YE',
          language: 'ar',
          maxResultCount: 1,
        });

        const loc = places?.[0]?.location;
        if (!active || !loc) return;
        const lat = loc.lat();
        const lng = loc.lng();
        // Keep coordinate strictly within Yemen geographic bounding box
        if (lat >= 11.5 && lat <= 19.5 && lng >= 41.5 && lng <= 54.5) {
          onGeocodeResolved({ lat, lng });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    };

    runLookup();
    return () => {
      active = false;
    };
  }, [placesLib, orderCity, orderDistrict, onGeocodeResolved]);

  // Draw completed and upcoming polylines imperatively using Maps JS library
  useEffect(() => {
    if (!map || !mapsLib) return;

    const currentIdx = checkpoints.findIndex((c) => c.id === currentCheckpoint.id);
    const completedPath =
      currentIdx >= 0
        ? checkpoints.slice(0, currentIdx + 1).map((c) => c.coords)
        : [];
    const remainingPath =
      currentIdx >= 0
        ? checkpoints.slice(currentIdx).map((c) => c.coords)
        : checkpoints.map((c) => c.coords);

    const completedLine = new mapsLib.Polyline({
      path: completedPath,
      geodesic: true,
      strokeColor: themePalette.brand,
      strokeOpacity: 0.95,
      strokeWeight: 4,
      map,
    });

    const dashSymbol: google.maps.Symbol = {
      path: 'M 0,-1 0,1',
      strokeOpacity: 0.75,
      scale: 3,
      strokeColor: themePalette.brandAccent,
    };

    const upcomingLine = new mapsLib.Polyline({
      path: remainingPath,
      geodesic: true,
      strokeOpacity: 0,
      icons: [
        {
          icon: dashSymbol,
          offset: '0',
          repeat: '14px',
        },
      ],
      map,
    });

    return () => {
      completedLine.setMap(null);
      upcomingLine.setMap(null);
    };
  }, [map, mapsLib, checkpoints, currentCheckpoint.id, themePalette.brand, themePalette.brandAccent]);

  // Fit viewport to active scope checkpoints
  useEffect(() => {
    if (!map || !coreLib || visibleCheckpoints.length === 0) return;

    if (visibleCheckpoints.length === 1) {
      map.panTo(visibleCheckpoints[0].coords);
      map.setZoom(11);
      return;
    }

    const bounds = new coreLib.LatLngBounds();
    visibleCheckpoints.forEach((cp) => bounds.extend(cp.coords));
    map.fitBounds(bounds, { top: 44, bottom: 44, left: 32, right: 32 });
  }, [map, coreLib, visibleCheckpoints, scope]);

  // Center explicitly on current shipment location when requested
  useEffect(() => {
    if (!map || focusTrigger === 0) return;
    map.panTo(currentCheckpoint.coords);
    map.setZoom(currentCheckpoint.scope === 'domestic' ? 11 : 6);
  }, [map, focusTrigger, currentCheckpoint]);

  // Smoothly pan to clicked checkpoint card or marker
  useEffect(() => {
    if (!map || !selectedCheckpointId) return;
    const found = checkpoints.find((c) => c.id === selectedCheckpointId);
    if (found) {
      map.panTo(found.coords);
    }
  }, [map, selectedCheckpointId, checkpoints]);

  return null;
};

interface CheckpointMarkerProps {
  checkpoint: ShipmentCheckpoint;
  index: number;
  selected: boolean;
  onSelect: (cp: ShipmentCheckpoint, marker: google.maps.marker.AdvancedMarkerElement | null) => void;
  onCloseInfo: () => void;
}

const CheckpointMarker: React.FC<CheckpointMarkerProps> = ({
  checkpoint,
  index,
  selected,
  onSelect,
  onCloseInfo,
}) => {
  const { theme } = useSeloo();
  const [markerEl, setMarkerEl] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const markerRef = useCallback(
    (m: google.maps.marker.AdvancedMarkerElement | null) => {
      setMarkerEl(m);
    },
    [],
  );

  const palette = getMarkerPalette(checkpoint, T.forTheme(theme));

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={checkpoint.coords}
        title={checkpoint.titleAr}
        zIndex={checkpoint.isLiveLocation ? 50 : 10 + index}
        onClick={() => onSelect(checkpoint, markerEl)}
      >
        {checkpoint.isLiveLocation ? (
          <div className="relative flex flex-col items-center">
            <span className="mb-1 whitespace-nowrap rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white shadow-md ring-2 ring-white">
              📍 الموقع الحالي
            </span>
            <div className="relative flex h-8 w-8 items-center justify-center">
              <span className="absolute inline-flex h-full w-full rounded-full border-4 border-emerald-400/50 bg-emerald-400/20" />
              <span className="relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-[11px] font-black text-white shadow-lg">
                {index + 1}
              </span>
            </div>
          </div>
        ) : (
          <Pin
            background={palette.background}
            borderColor={palette.borderColor}
            glyphColor={palette.glyphColor}
            scale={palette.scale}
          >
            <span className="text-[10px] font-black">{index + 1}</span>
          </Pin>
        )}
      </AdvancedMarker>

      {selected && markerEl && (
        <InfoWindow
          anchor={markerEl}
          maxWidth={260}
          onCloseClick={onCloseInfo}
        >
          <div dir="rtl" className="space-y-1 rounded-lg bg-t-card p-1.5 text-right font-sans text-t-ink">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-t-ink">
                {checkpoint.titleAr}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  checkpoint.isLiveLocation
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : checkpoint.status === 'completed'
                    ? 'bg-t-surface-muted text-t-brand-ink'
                    : 'bg-gray-100 text-gray-600 dark:bg-t-surface dark:text-t-muted'
                }`}
              >
                {checkpoint.isLiveLocation
                  ? 'الموقع الحالي'
                  : checkpoint.status === 'completed'
                  ? 'مكتمل'
                  : checkpoint.status === 'cancelled'
                  ? 'ملغي'
                  : 'قادم'}
              </span>
            </div>
            <div className="text-[11px] font-semibold text-t-brand-ink">
              {checkpoint.locationLabel}
            </div>
            <p className="text-[11px] leading-relaxed text-t-ink-soft">
              {checkpoint.detailsAr}
            </p>
            <div className="border-t border-t-subtle pt-1 text-[10px] text-t-muted">
              الناقل: {checkpoint.carrierAr} · المرجع: {checkpoint.trackingRef}
              {checkpoint.timestamp ? ` · ${formatDateAr(checkpoint.timestamp)}` : ''}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const ShipmentTrackingMap: React.FC<ShipmentTrackingMapProps> = ({
  order,
  settings,
}) => {
  const { theme } = useSeloo();
  const [apiKey, setApiKey] = useState<string>(() => {
    const k = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    return k && k !== 'MY_GOOGLE_MAPS_API_KEY' ? String(k) : '';
  });
  const [keyLoading, setKeyLoading] = useState<boolean>(() => {
    const k = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    return !k || k === 'MY_GOOGLE_MAPS_API_KEY';
  });
  const [scope, setScope] = useState<TrackingScope>('all');
  const [selectedCheckpointId, setSelectedCheckpointId] = useState<string | null>(null);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [geocodedDest, setGeocodedDest] = useState<LatLngPoint | null>(null);
  const [trackingPhotoZoom, setTrackingPhotoZoom] = useState(false);
  const mapSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setGeocodedDest(null);
  }, [order.id, order.address.city, order.address.district]);

  useEffect(() => {
    if (apiKey) {
      setKeyLoading(false);
      return;
    }
    let mounted = true;
    fetch('/api/maps-config')
      .then((res) => res.json())
      .then((data: { ok?: boolean; apiKey?: string }) => {
        if (!mounted) return;
        if (data?.ok && data.apiKey) {
          setApiKey(data.apiKey);
        }
      })
      .catch(() => {
        // Fallback handled smoothly by UI notice below
      })
      .finally(() => {
        if (mounted) setKeyLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [apiKey]);

  const summary = useMemo(
    () => buildShipmentTrackingSummary(order, settings, geocodedDest),
    [order, settings, geocodedDest],
  );

  const visibleCheckpoints = useMemo(() => {
    if (scope === 'all') return summary.checkpoints;
    return summary.checkpoints.filter((c) => c.scope === scope);
  }, [summary.checkpoints, scope]);

  const activeCheckpoint = useMemo(
    () =>
      summary.checkpoints.find((c) => c.id === selectedCheckpointId) ||
      summary.currentCheckpoint,
    [summary.checkpoints, summary.currentCheckpoint, selectedCheckpointId],
  );

  const handleSelectCheckpoint = useCallback((cp: ShipmentCheckpoint) => {
    setSelectedCheckpointId(cp.id);
    if (cp.scope !== scope && scope !== 'all') {
      setScope('all');
    }
  }, [scope]);

  return (
    <div
      ref={mapSectionRef}
      className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs space-y-3.5 dark:border-[#342370] dark:bg-[#130F24]"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#221947] dark:text-[#C4B5FD]">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
              التتبع المباشر للشحنة (دولي ومحلي)
            </h3>
            <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
              {summary.phaseBadgeAr}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-extrabold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <Navigation className="h-3 w-3" />
          {summary.progressPercent}% مكتمل
        </span>
      </div>

      {/* Progress Bar */}
      <div className="h-2 w-full overflow-hidden rounded-full bg-t-surface-muted">
        <div
          className="h-full rounded-full bg-gradient-to-l from-emerald-500 via-t-brand to-t-brand-ink transition-all duration-500"
          style={{ width: `${Math.max(4, summary.progressPercent)}%` }}
        />
      </div>

      {/* International & Domestic Summary Cards */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className={`rounded-xl p-2.5 text-xs ${T.surface}`}>
          <div className="flex items-center justify-between gap-1 font-extrabold text-t-brand-ink">
            <span className="inline-flex items-center gap-1">
              <Plane className="h-3.5 w-3.5" />
              الشحن الدولي
            </span>
            <span dir="ltr" className="font-mono text-[10px]">
              {summary.internationalRef}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-t-muted">
            {summary.originLabel} ← منفذ اليمن
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/25">
          <div className="flex items-center justify-between gap-1 font-extrabold text-emerald-800 dark:text-emerald-300">
            <span className="inline-flex items-center gap-1">
              <Truck className="h-3.5 w-3.5" />
              التوصيل المحلي
            </span>
            <span dir="ltr" className="font-mono text-[10px]">
              {summary.domesticRef}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-emerald-900/80 dark:text-emerald-200/80">
            مركز الفرز ← {summary.destinationLabel}
          </div>
        </div>
      </div>

      {/* External Tracking Link & Attached Tracking Screenshot */}
      {(sanitizeExternalUrl(order.trackingUrl) || sanitizeImageUrl(order.trackingImageUrl)) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 text-xs dark:border-[#342370] dark:bg-[#1B1536]">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="text-xs font-extrabold text-[#5B21B6] dark:text-[#DDD6FE]">
              رابط وصورة التتبع المرفقة من فريق الشحن
            </div>
            {sanitizeExternalUrl(order.trackingUrl) && (
              <a
                href={sanitizeExternalUrl(order.trackingUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>فتح رابط التتبع المباشر</span>
              </a>
            )}
          </div>
          {sanitizeImageUrl(order.trackingImageUrl) && (
            <button
              type="button"
              onClick={() => setTrackingPhotoZoom(true)}
              className="group flex items-center gap-2 rounded-xl border border-[#E9D5FF] bg-white p-1.5 text-[11px] font-bold text-[#7C3AED] hover:border-[#7C3AED] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
            >
              <img
                src={sanitizeImageUrl(order.trackingImageUrl)}
                alt="صورة التتبع"
                className="h-12 w-12 rounded-lg object-cover"
              />
              <span className="inline-flex items-center gap-1 px-1">
                <ImageIcon className="h-3.5 w-3.5" />
                تكبير
              </span>
            </button>
          )}
        </div>
      )}

      {/* Current Live Location Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div className="min-w-0">
            <div className="truncate font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              الموقع الحالي: {summary.currentCheckpoint.titleAr}
            </div>
            <div className="truncate text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
              {summary.currentCheckpoint.locationLabel} · المدة المتوقعة:{' '}
              {summary.estimatedWindowAr}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setScope('all');
            setSelectedCheckpointId(summary.currentCheckpoint.id);
            setFocusTrigger((n) => n + 1);
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-700 print:hidden"
        >
          <Navigation className="h-3 w-3" />
          تحديد الموقع الحالي
        </button>
      </div>

      {/* Scope Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="inline-flex rounded-xl bg-[#F7F5FB] p-1 dark:bg-[#1B1536]">
          {(
            [
              { key: 'all', label: 'المسار الكامل', icon: Globe2 },
              { key: 'international', label: 'الشحن الدولي', icon: Plane },
              { key: 'domestic', label: 'التوصيل المحلي', icon: Truck },
            ] as Array<{ key: TrackingScope; label: string; icon: React.ElementType }>
          ).map((tab) => {
            const Icon = tab.icon;
            const active = scope === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setScope(tab.key)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                  active
                    ? 'bg-t-brand text-white shadow-xs'
                    : 'text-t-muted hover:text-t-ink'
                }`}
              >
                <Icon className="h-3 w-3" />
                {tab.label}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] text-t-muted">
          اضغط على أي علامة لعرض تفاصيل المحطة
        </span>
      </div>

      {/* Interactive Google Map Canvas (CF2: explicit height) */}
      <div className="relative h-[320px] w-full overflow-hidden rounded-2xl border border-t-border bg-t-bg sm:h-[360px]">
        {keyLoading ? (
          <div className="flex h-full w-full items-center justify-center gap-2 text-xs font-bold text-t-muted">
            <Loader2 className="h-4 w-4 animate-spin text-t-brand-accent" />
            <span>جاري تحميل خريطة التتبع التفاعلية...</span>
          </div>
        ) : !apiKey ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center">
            <MapPin className="h-7 w-7 text-t-brand-accent" />
            <div className="text-xs font-extrabold text-t-ink">
              خريطة Google التفاعلية بانتظار تفعيل مفتاح الخرائط
            </div>
            <p className="max-w-xs text-[11px] text-t-muted">
              يمكنك متابعة جميع محطات الشحنة الدولية والمحلية في القائمة أدناه.
            </p>
          </div>
        ) : (
          <APIProvider
            apiKey={apiKey}
            language="ar"
            region="YE"
            libraries={['marker', 'maps', 'places']}
          >
            <GoogleMap
              mapId="DEMO_MAP_ID"
              colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
              defaultCenter={summary.currentCheckpoint.coords}
              defaultZoom={scope === 'domestic' ? 7 : 4}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <RouteOverlayController
                checkpoints={summary.checkpoints}
                visibleCheckpoints={visibleCheckpoints}
                currentCheckpoint={summary.currentCheckpoint}
                selectedCheckpointId={selectedCheckpointId}
                scope={scope}
                focusTrigger={focusTrigger}
                orderCity={order.address.city}
                orderDistrict={order.address.district}
                onGeocodeResolved={setGeocodedDest}
              />

              {visibleCheckpoints.map((cp) => {
                const overallIndex = summary.checkpoints.findIndex((x) => x.id === cp.id);
                return (
                  <CheckpointMarker
                    key={cp.id}
                    checkpoint={cp}
                    index={overallIndex >= 0 ? overallIndex : 0}
                    selected={activeCheckpoint.id === cp.id && selectedCheckpointId === cp.id}
                    onSelect={(chosen) => setSelectedCheckpointId(chosen.id)}
                    onCloseInfo={() => setSelectedCheckpointId(null)}
                  />
                );
              })}
            </GoogleMap>
          </APIProvider>
        )}
      </div>

      {/* Synchronized Waypoints Stepper */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
          <span>محطات مسار الشحنة ({visibleCheckpoints.length})</span>
          <span className="text-[10px] font-semibold text-[#6B7671] dark:text-[#A79CC8]">
            {scope === 'all'
              ? 'دولي + محلي'
              : scope === 'international'
              ? 'المسار الدولي فقط'
              : 'المسار المحلي فقط'}
          </span>
        </div>

        <div className="space-y-1.5">
          {visibleCheckpoints.map((cp) => {
            const overallIdx = summary.checkpoints.findIndex((x) => x.id === cp.id);
            const isSelected = selectedCheckpointId === cp.id;
            return (
              <button
                key={cp.id}
                type="button"
                onClick={() => handleSelectCheckpoint(cp)}
                className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-right transition ${
                  cp.isLiveLocation
                    ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                    : isSelected
                    ? 'border-t-brand bg-t-surface'
                    : 'border-t-subtle bg-t-card hover:bg-t-surface/60'
                }`}
              >
                <div
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${
                    cp.isLiveLocation
                      ? 'bg-emerald-600 text-white'
                      : cp.status === 'completed'
                      ? 'bg-t-brand text-white'
                      : 'bg-gray-200 text-gray-600 dark:bg-t-subtle dark:text-t-muted'
                  }`}
                >
                  {cp.status === 'completed' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : cp.scope === 'international' ? (
                    <Plane className="h-3.5 w-3.5" />
                  ) : (
                    <Package className="h-3.5 w-3.5" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-t-ink">
                      {overallIdx + 1}. {cp.titleAr}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        cp.isLiveLocation
                          ? 'bg-emerald-600 text-white'
                          : cp.scope === 'international'
                          ? 'bg-t-surface-muted text-t-brand-ink'
                          : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                      }`}
                    >
                      {cp.isLiveLocation
                        ? 'الموقع الحالي'
                        : cp.scope === 'international'
                        ? 'دولي'
                        : 'محلي'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-semibold text-[#6B7671] dark:text-[#A79CC8]">
                    {cp.locationLabel}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#4B5563] dark:text-[#C4B8E8]">
                    {cp.detailsAr}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                    <span>الناقل: {cp.carrierAr}</span>
                    <span>المرجع: {cp.trackingRef}</span>
                    <span>
                      {cp.timestamp ? `التحديث: ${formatDateAr(cp.timestamp)}` : `الجدول: ${cp.etaAr}`}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {trackingPhotoZoom && order.trackingImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setTrackingPhotoZoom(false)}
        >
          <div
            className="relative max-h-[90vh] max-w-xl overflow-hidden rounded-2xl bg-t-card p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setTrackingPhotoZoom(false)}
              className="absolute left-3 top-3 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={order.trackingImageUrl}
              alt="صورة تتبع الشحنة"
              className="max-h-[82vh] w-auto rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
