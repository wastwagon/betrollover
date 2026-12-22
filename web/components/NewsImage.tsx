'use client';

import Image, { type ImageProps } from 'next/image';
import { useState } from 'react';

/** next/image that removes itself when the remote file is missing (e.g. a player with no API-Sports photo). */
export default function NewsImage(props: ImageProps) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <Image {...props} alt={props.alt} onError={() => setFailed(true)} />;
}
