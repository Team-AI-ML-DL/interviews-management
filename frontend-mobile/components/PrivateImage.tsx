import React, { useEffect, useState } from "react";
import { Image, type ImageProps } from "react-native";

type Props = Omit<ImageProps, "source" | "onError"> & {
  uri: string;
  /** Returns a freshly signed URL; called once if `uri` (an earlier presigned URL) fails. */
  refresh: () => Promise<string>;
};

/** `<Image>` for a private S3 object that recovers from an expired presigned URL by
 * re-signing once through the API. */
export function PrivateImage({ uri, refresh, ...rest }: Props) {
  const [current, setCurrent] = useState(uri);
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    setCurrent(uri);
    setRetried(false);
  }, [uri]);

  return (
    <Image
      {...rest}
      source={{ uri: current }}
      onError={() => {
        if (retried) return;
        setRetried(true);
        refresh().then(setCurrent).catch(() => {});
      }}
    />
  );
}
