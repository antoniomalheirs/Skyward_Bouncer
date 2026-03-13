'use client';

import { useEffect, useRef } from 'react';

export default function AdUnit() {
  const adLoadedRef = useRef(false);

  useEffect(() => {
    // Only push if we haven't already for this instance
    if (!adLoadedRef.current) {
      adLoadedRef.current = true;
      try {
        // @ts-ignore
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch (e) {
        console.error("AdSense Error:", e);
      }
    }
  }, []);

  return (
    <div className="w-full flex justify-center items-center bg-black/10 overflow-hidden relative" style={{ minHeight: '100px' }}>
      <ins className="adsbygoogle"
           style={{ display: "block", width: "100%", height: "100%", minWidth: "250px", minHeight: "100px" }}
           data-ad-client="ca-pub-7148227280973433"
           data-ad-slot="7869759145"
           data-ad-format="auto"
           data-full-width-responsive="true"></ins>
    </div>
  );
}
