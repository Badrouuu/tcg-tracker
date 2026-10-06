"use client";

import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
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
  readOnly?: boolean;
}

function LocationMarker({ onPointSelected, selectedPoint, readOnly }: any) {
  const [position, setPosition] = useState<Point | null>(selectedPoint);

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

export default function Map({ center, zoom = 13, onPointSelected, selectedPoint, readOnly = false }: MapProps) {
  // Fix Next.js hydration issues with Leaflet by ensuring it only renders on client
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
    </MapContainer>
  );
}
