import React from "react";
import Image from "next/image";

export interface BrandLogoProps {
  readonly size?: number;
  readonly alt?: string;
  readonly className?: string;
  readonly priority?: boolean;
}

/** Shared in-app Gaps logo backed by the pre-built 256px brand asset. */
export function BrandLogo({
  size = 36,
  alt = "Gaps",
  className = "",
  priority = false,
}: BrandLogoProps) {
  return (
    <Image
      src="/icons/logo-256.png"
      alt={alt}
      width={size}
      height={size}
      unoptimized
      priority={priority}
      aria-hidden={alt === "" ? true : undefined}
      className={`shrink-0 select-none ${className}`.trim()}
    />
  );
}
