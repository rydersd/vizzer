import type * as React from "react";
import { useRender } from "@base-ui/react/use-render";

type HeadingProps = React.ComponentPropsWithoutRef<"h1"> & {
  level: 1 | 2;
};

/**
 * Local shadcn-style component: composition comes from Base UI while all
 * appearance remains owned by the Vizzer view stylesheet.
 */
export function Heading({ level, ...props }: HeadingProps) {
  const tag = level === 1 ? "h1" : "h2";
  return useRender({
    defaultTagName: tag,
    props,
  });
}
