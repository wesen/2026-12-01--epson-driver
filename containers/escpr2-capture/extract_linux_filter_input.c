#include <cups/raster.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

/* Convert one CUPS RGB raster page to Epson's Linux filter stdin framing.
 * The wrapper writes: total-page-count=1, page-number=0, then RGB bytes. */
int main(int argc, char **argv) {
    if (argc != 2) {
        fprintf(stderr, "usage: %s INPUT.cups-raster\n", argv[0]);
        return 2;
    }
    int descriptor = open(argv[1], O_RDONLY);
    if (descriptor < 0) {
        perror("open");
        return 1;
    }
    cups_raster_t *raster = cupsRasterOpen(descriptor, CUPS_RASTER_READ);
    if (raster == NULL) {
        fprintf(stderr, "cupsRasterOpen failed\n");
        close(descriptor);
        return 1;
    }
    cups_page_header2_t header;
    if (!cupsRasterReadHeader2(raster, &header)) {
        fprintf(stderr, "input has no CUPS raster page\n");
        cupsRasterClose(raster);
        return 1;
    }
    if (header.cupsBitsPerColor != 8 || header.cupsNumColors != 3 ||
        header.cupsBitsPerPixel != 24 || header.cupsBytesPerLine != header.cupsWidth * 3) {
        fprintf(stderr, "expected packed 8-bit RGB raster; got bpc=%u colors=%u bpp=%u row=%u width=%u\n",
                header.cupsBitsPerColor, header.cupsNumColors, header.cupsBitsPerPixel,
                header.cupsBytesPerLine, header.cupsWidth);
        cupsRasterClose(raster);
        return 1;
    }
    unsigned char framing[] = {1, 0};
    if (fwrite(framing, sizeof(framing), 1, stdout) != 1) {
        perror("write framing");
        cupsRasterClose(raster);
        return 1;
    }
    unsigned char *row = malloc(header.cupsBytesPerLine);
    if (row == NULL) {
        perror("malloc");
        cupsRasterClose(raster);
        return 1;
    }
    for (unsigned y = 0; y < header.cupsHeight; y++) {
        if (cupsRasterReadPixels(raster, row, header.cupsBytesPerLine) != header.cupsBytesPerLine ||
            fwrite(row, header.cupsBytesPerLine, 1, stdout) != 1) {
            fprintf(stderr, "unable to transfer row %u\n", y);
            free(row);
            cupsRasterClose(raster);
            return 1;
        }
    }
    free(row);
    fprintf(stderr, "extracted %ux%u RGB raster at %ux%u dpi\n", header.cupsWidth, header.cupsHeight,
            header.HWResolution[0], header.HWResolution[1]);
    cupsRasterClose(raster);
    return 0;
}
