/* Minimal dynamic probe for Epson PICCommon's instance lifecycle.
 *
 * This source intentionally does not select a printer, create a macOS print
 * session, set PIC data, synchronize data to a driver, call CUPS, or make a
 * network connection. It establishes only whether PICCommon can create and
 * destroy its opaque public instance on this host.
 */

#include <dlfcn.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define DEFAULT_PIC_COMMON \
  "/Library/Printers/EPSON/EPSON PIC Folder/PICCommon.framework/Versions/A/PICCommon"

/* Recovered from the arm64 public PIC_CreateInstance/PIC_DisposeInstance ABI.
 * The internals stay opaque; only the C API owns and frees impl. */
typedef struct {
  uint32_t kind;
  uint32_t reserved;
  void *impl;
} pic_instance;

typedef long (*pic_create_instance_fn)(pic_instance *instance, long type);
typedef void (*pic_dispose_instance_fn)(pic_instance *instance);

static int fail(const char *stage, const char *detail) {
  fprintf(stderr, "{\"ok\":false,\"stage\":\"%s\",\"detail\":\"%s\"}\n", stage, detail);
  return 1;
}

int main(int argc, char *argv[]) {
  const char *framework_path = DEFAULT_PIC_COMMON;
  void *framework;
  pic_create_instance_fn create_instance;
  pic_dispose_instance_fn dispose_instance;
  pic_instance instance;
  long create_status;

  if (argc > 2) {
    return fail("arguments", "usage: picctl [PICCommon-path]");
  }
  if (argc == 2) {
    framework_path = argv[1];
  }
  framework = dlopen(framework_path, RTLD_LOCAL | RTLD_NOW);
  if (framework == NULL) {
    return fail("dlopen", dlerror());
  }
  create_instance = (pic_create_instance_fn)dlsym(framework, "PIC_CreateInstance");
  dispose_instance = (pic_dispose_instance_fn)dlsym(framework, "PIC_DisposeInstance");
  if (create_instance == NULL || dispose_instance == NULL) {
    dlclose(framework);
    return fail("dlsym", "PICCommon is missing an instance lifecycle symbol");
  }

  memset(&instance, 0, sizeof(instance));
  create_status = create_instance(&instance, 0);
  printf(
      "{\"ok\":%s,\"operation\":\"create-dispose\",\"create_status\":%ld,"
      "\"instance_kind\":%" PRIu32 ",\"instance_impl_present\":%s}\n",
      create_status == 0 && instance.impl != NULL ? "true" : "false", create_status,
      instance.kind, instance.impl != NULL ? "true" : "false");
  if (instance.impl != NULL) {
    dispose_instance(&instance);
  }
  dlclose(framework);
  return create_status == 0 ? 0 : 1;
}
