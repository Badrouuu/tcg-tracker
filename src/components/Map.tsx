"use client";

import { MapContainer, TileLayer, Marker, Polyline, useMapEvents, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useState } from "react";
import L from "leaflet";

// Correction du bug d'icône par défaut sous Next.js (remplace leaflet-defaulticon-compatibility)
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

interface Point {
  lat: number;
  lng: number;
}

interface MapProps {
  center: Point;
  zoom?: number;
  onPointSelected?: (point: Point, address: string) => void;
  selectedPoint?: Point | null;
  destinationPoint?: Point | null;
  readOnly?: boolean;
}

function LocationMarker({ onPointSelected, selectedPoint, readOnly }: any) {
  const [position, setPosition] = useState<Point | null>(selectedPoint);

  useEffect(() => {
    setPosition(selectedPoint);
  }, [selectedPoint]);

  useMapEvents({
    click(e) {
      if (readOnly) return;
      const { lat, lng } = e.latlng;
      setPosition({ lat, lng });
      
      // Reverse Geocoding (Nominatim OpenStreetMap)
      fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`)
        .then(res => res.json())
        .then(data => {
          const address = data.address?.city || data.address?.town || data.address?.village || data.name || "Position sélectionnée";
          if (onPointSelected) onPointSelected({ lat, lng }, address);
        })
        .catch(() => {
          if (onPointSelected) onPointSelected({ lat, lng }, "Position personnalisée");
        });
    },
  });

  return position === null ? null : (
    <Marker position={position}></Marker>
  );
}

function RoutePolyline({ start, end }: { start: Point; end: Point }) {
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([]);
  const map = useMap();

  useEffect(() => {
    if (!start || !end) return;

    // Appel à l'API publique et gratuite OSRM (Open Source Routing Machine)
    const url = `https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;

    fetch(url)
      .then(res => res.json())
      .then(data => {
        if (data.routes && data.routes[0]?.geometry?.coordinates) {
          // GeoJSON donne [lng, lat], Leaflet veut [lat, lng]
          const coords = data.routes[0].geometry.coordinates.map((c: [number, number]) => [c[1], c[0]] as [number, number]);
          setRouteCoordinates(coords);
          
          // Ajuster la vue pour voir tout le trajet
          const bounds = L.latLngBounds(coords);
          map.fitBounds(bounds, { padding: [40, 40] });
        }
      })
      .catch(() => {
        // Fallback ligne droite si OSRM est indisponible
        setRouteCoordinates([[start.lat, start.lng], [end.lat, end.lng]]);
      });
  }, [start.lat, start.lng, end.lat, end.lng, map]);

  if (routeCoordinates.length === 0) return null;

  return <Polyline positions={routeCoordinates} color="#3b82f6" weight={5} opacity={0.8} dashArray="8, 8" />;
}

export default function Map({ center, zoom = 13, onPointSelected, selectedPoint, destinationPoint, readOnly = false }: MapProps) {
  const [isMounted, setIsMounted] = useState(false);
  
  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) return <div className="w-full h-[300px] bg-muted animate-pulse rounded-md flex items-center justify-center">Chargement de la carte...</div>;

  return (
    <MapContainer center={center} zoom={zoom} scrollWheelZoom={true} style={{ height: "300px", width: "100%", borderRadius: "0.5rem", zIndex: 0 }}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <LocationMarker onPointSelected={onPointSelected} selectedPoint={selectedPoint} readOnly={readOnly} />
      {destinationPoint && (
        <Marker position={destinationPoint} />
      )}
      {selectedPoint && destinationPoint && (
        <RoutePolyline start={selectedPoint} end={destinationPoint} />
      )}
    </MapContainer>
  );
}
