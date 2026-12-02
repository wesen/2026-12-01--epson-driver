/*
 * Standalone, bounded probe for Epson's local ECXVp APF framework.
 *
 * Default: dlopen + resolve the public Photo API only.
 * --call-null-contract: calls PhotoCreate(NULL, NULL, NULL). Static analysis
 * proves ECXVp returns status 12 at its first null check, before manager
 * allocation or any image/cache/printer operation. Do not add guessed struct
 * definitions or non-null calls here until the ABI is independently recovered.
 */

#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define DEFAULT_FRAMEWORK "/Library/Printers/EPSON/InkjetPrinter2/APF/ECXVp.framework/Versions/A/ECXVp"

typedef int (*photo_create_fn)(void *job, void *apf_info, void **manager);

static const char *const REQUIRED_SYMBOLS[] = {
    "PhotoCreate", "PhotoCreateJob", "PhotoInit", "PhotoSrcAdd",
    "PhotoDoSamp", "PhotoDoEnhance", "PhotoDestGet", "PhotoDestroy",
};

static void usage(const char *name) {
    fprintf(stderr, "usage: %s [--framework PATH] [--call-null-contract]\n", name);
}

int main(int argc, char **argv) {
    const char *framework = DEFAULT_FRAMEWORK;
    int call_null_contract = 0;
    for (int index = 1; index < argc; ++index) {
        if (strcmp(argv[index], "--framework") == 0 && index + 1 < argc) {
            framework = argv[++index];
        } else if (strcmp(argv[index], "--call-null-contract") == 0) {
            call_null_contract = 1;
        } else {
            usage(argv[0]);
            return 64;
        }
    }

    void *handle = dlopen(framework, RTLD_NOW | RTLD_LOCAL);
    if (handle == NULL) {
        fprintf(stderr, "cannot load %s: %s\n", framework, dlerror());
        return 1;
    }
    photo_create_fn photo_create = NULL;
    for (size_t index = 0; index < sizeof(REQUIRED_SYMBOLS) / sizeof(REQUIRED_SYMBOLS[0]); ++index) {
        void *symbol = dlsym(handle, REQUIRED_SYMBOLS[index]);
        if (symbol == NULL) {
            fprintf(stderr, "missing %s: %s\n", REQUIRED_SYMBOLS[index], dlerror());
            dlclose(handle);
            return 1;
        }
        if (strcmp(REQUIRED_SYMBOLS[index], "PhotoCreate") == 0) {
            photo_create = (photo_create_fn)symbol;
        }
    }

    int status = -1;
    if (call_null_contract) {
        status = photo_create(NULL, NULL, NULL);
        if (status != 12) {
            fprintf(stderr, "PhotoCreate null contract returned %d, expected 12\n", status);
            dlclose(handle);
            return 1;
        }
    }
    printf("{\"framework\":\"%s\",\"resolved_symbols\":%zu,\"null_contract_called\":%s",
           framework, sizeof(REQUIRED_SYMBOLS) / sizeof(REQUIRED_SYMBOLS[0]),
           call_null_contract ? "true" : "false");
    if (call_null_contract) {
        printf(",\"photo_create_null_status\":%d", status);
    }
    puts("}");
    dlclose(handle);
    return 0;
}
