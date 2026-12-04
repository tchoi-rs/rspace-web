import Button from "@mui/material/Button";
import { ThemeProvider } from "@mui/material/styles";
import React from "react";
import createAccentedTheme from "@/accentedTheme";
import { ACCENT_COLOR } from "@/assets/branding/rspace/gallery";
import { LandmarksProvider } from "@/components/LandmarksContext";
import { incrementForever, take } from "@/util/iterators";
import { Optional } from "@/util/optional";
import { Description, LocalGalleryFile } from "../useGalleryListing";
import { GallerySelection } from "../useGallerySelection";
import Carousel from "./Carousel";

function carouselFiles(version: number) {
  return [...take(incrementForever(), 8)].map(
    (i) =>
      new LocalGalleryFile({
        id: i,
        globalId: `GF${i}`,
        name: `Image${i}.jpg`,
        extension: "jpg",
        creationDate: new Date("2023-01-01T00:00:00Z"),
        modificationDate: new Date(`2023-01-0${version}T00:00:00Z`),
        description: Description.Empty(),
        type: "Image",
        isSystemFolder: false,
        isSharedFolder: false,
        ownerId: 1,
        ownerName: "user1",
        ownerUsername: "user1",
        path: [],
        gallerySection: "Images",
        size: 0,
        version,
        thumbnailId: null,
        originalImageId: null,
        metadata: {},
        token: "",
      }),
  );
}

function CarouselStory({ version }: { version: number }) {
  return (
    <ThemeProvider theme={createAccentedTheme(ACCENT_COLOR)}>
      <LandmarksProvider>
        <GallerySelection onlyAllowSingleSelection>
          <Carousel
            listing={{
              tag: "list",
              list: carouselFiles(version),
              totalHits: 8,
              loadMore: Optional.empty<() => Promise<void>>(),
              refreshing: false,
            }}
          />
        </GallerySelection>
      </LandmarksProvider>
    </ThemeProvider>
  );
}

export function SimpleCarousel() {
  return <CarouselStory version={1} />;
}

export function RefreshableCarousel() {
  const [version, setVersion] = React.useState(1);
  const refreshListingLabel = "Refresh listing";
  return (
    <>
      <Button onClick={() => setVersion(2)}>{refreshListingLabel}</Button>
      <CarouselStory version={version} />
    </>
  );
}
