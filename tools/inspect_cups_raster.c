#include <cups/raster.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc != 2) {
        fprintf(stderr, "usage: %s INPUT.raster\n", argv[0]);
        return 2;
    }
    int descriptor = open(argv[1], O_RDONLY);
    if (descriptor < 0) {
        perror("open");
        return 1;
    }
    cups_raster_t *raster = cupsRasterOpen(descriptor, CUPS_RASTER_READ);
    if (!raster) {
        fprintf(stderr, "cupsRasterOpen failed\n");
        close(descriptor);
        return 1;
    }
    cups_page_header2_t header;
    if (!cupsRasterReadHeader2(raster, &header)) {
        fprintf(stderr, "cupsRasterReadHeader2 failed\n");
        cupsRasterClose(raster);
        return 1;
    }
    printf("{\n");
    printf("  \"media_class\": \"%s\",\n", header.MediaClass);
    printf("  \"media_type\": \"%s\",\n", header.MediaType);
    printf("  \"output_type\": \"%s\",\n", header.OutputType);
    printf("  \"width\": %u,\n", header.cupsWidth);
    printf("  \"height\": %u,\n", header.cupsHeight);
    printf("  \"resolution\": [%u, %u],\n", header.HWResolution[0], header.HWResolution[1]);
    printf("  \"bits_per_color\": %u,\n", header.cupsBitsPerColor);
    printf("  \"bits_per_pixel\": %u,\n", header.cupsBitsPerPixel);
    printf("  \"bytes_per_line\": %u,\n", header.cupsBytesPerLine);
    printf("  \"color_space\": %u,\n", header.cupsColorSpace);
    printf("  \"num_colors\": %u,\n", header.cupsNumColors);
    printf("  \"copies\": %u,\n", header.NumCopies);
    printf("  \"page_size_points\": [%.3f, %.3f]\n", header.cupsPageSize[0], header.cupsPageSize[1]);
    printf("}\n");
    cupsRasterClose(raster);
    return 0;
}
