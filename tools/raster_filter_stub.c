#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

extern char **environ;

static int copy_fd(int source, int destination, unsigned long long *total) {
    char buffer[64 * 1024];
    *total = 0;
    for (;;) {
        ssize_t count = read(source, buffer, sizeof(buffer));
        if (count == 0) return 0;
        if (count < 0) return errno;
        ssize_t offset = 0;
        while (offset < count) {
            ssize_t written = write(destination, buffer + offset, (size_t)(count - offset));
            if (written < 0) return errno;
            offset += written;
        }
        *total += (unsigned long long)count;
    }
}

int main(int argc, char **argv) {
    umask(0022);
    char directory[] = "/private/tmp/epson-raster-stub/job-XXXXXX";
    if (mkdir("/private/tmp/epson-raster-stub", 0777) != 0 && errno != EEXIST) {
        fprintf(stderr, "ERROR: stub cannot create capture root: %s\n", strerror(errno));
        return 1;
    }
    chmod("/private/tmp/epson-raster-stub", 0777);
    if (!mkdtemp(directory)) {
        fprintf(stderr, "ERROR: stub cannot create capture directory: %s\n", strerror(errno));
        return 1;
    }
    chmod(directory, 0755);

    char path[PATH_MAX];
    snprintf(path, sizeof(path), "%s/metadata.txt", directory);
    FILE *metadata = fopen(path, "w");
    if (!metadata) return 1;
    time_t now = time(NULL);
    fprintf(metadata, "timestamp=%lld\nuid=%u\ngid=%u\nargc=%d\n",
            (long long)now, getuid(), getgid(), argc);
    for (int index = 0; index < argc; index++) {
        fprintf(metadata, "argv[%d]=%s\n", index, argv[index] ? argv[index] : "(null)");
    }
    fclose(metadata);

    snprintf(path, sizeof(path), "%s/environment.txt", directory);
    FILE *environment = fopen(path, "w");
    if (environment) {
        for (char **entry = environ; *entry; entry++) fprintf(environment, "%s\n", *entry);
        fclose(environment);
    }

    int source = STDIN_FILENO;
    if (argc > 6) {
        source = open(argv[6], O_RDONLY);
        if (source < 0) {
            fprintf(stderr, "ERROR: stub cannot open input file: %s\n", strerror(errno));
            return 1;
        }
    }
    snprintf(path, sizeof(path), "%s/input.raster", directory);
    int destination = open(path, O_CREAT | O_EXCL | O_WRONLY, 0644);
    if (destination < 0) return 1;
    unsigned long long bytes = 0;
    int result = copy_fd(source, destination, &bytes);
    close(destination);
    if (source != STDIN_FILENO) close(source);

    snprintf(path, sizeof(path), "%s/result.txt", directory);
    FILE *status = fopen(path, "w");
    if (status) {
        fprintf(status, "bytes=%llu\ncopy_errno=%d\n", bytes, result);
        fclose(status);
    }
    fprintf(stderr, "INFO: Epson raster capture stub saved %llu bytes in %s\n", bytes, directory);
    return result == 0 ? 0 : 1;
}
