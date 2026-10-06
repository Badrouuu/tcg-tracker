"use client";

import dynamic from 'next/dynamic';

const DynamicMap = dynamic(() => import('./Map'), {
  ssr: false,
  loading: () => <div className="w-full h-[300px] bg-muted animate-pulse rounded-md flex items-center justify-center">Chargement de la carte...</div>
});

export default DynamicMap;
