'use client';

import { useParams } from 'next/navigation';
import PosSignIn from '../../_components/PosSignIn';

/** An outlet's POS link: /outlet-pos/access/{key}. */
export default function OutletPosAccessPage() {
  const params = useParams<{ key: string }>();
  // Keys are letters and digits only, so the value needs no decoding.
  const key = typeof params?.key === 'string' ? params.key : '';
  return <PosSignIn accessKey={key} />;
}
