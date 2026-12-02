/* Minimal dynamic probe for Epson PICCommon's instance lifecycle and local
 * printer-resolution boundary.
 *
 * Its default mode only creates/destroys an opaque PIC instance. The explicit
 * ``specify QUEUE`` mode passes one supplied identifier to PIC's local
 * resolution API. Neither mode sets PIC data, synchronizes it to a driver,
 * invokes a filter or CUPS command, nor makes a network connection.
 */

#include <dlfcn.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define DEFAULT_PIC_COMMON \
  "/Library/Printers/EPSON/EPSON PIC Folder/PICCommon.framework/Versions/A/PICCommon"
#define DEFAULT_PIC3 \
  "/Library/Printers/EPSON/EPSON PIC Folder/Modules/PIC3.framework/Versions/A/PIC3"

/* NativeEngine's PICAccessor passes this as PICCommon's internal-version
 * argument. It is recovered from the installed x86_64 Epson Print Layout
 * binary, rather than guessed from the public factory signature. */
#define EPSON_PRINT_LAYOUT_PIC_INTERNAL_VERSION 0xA28L

/* Recovered from the arm64 public PIC_CreateInstance/PIC_DisposeInstance ABI.
 * The internals stay opaque; only the C API owns and frees impl. */
typedef struct {
  uint32_t kind;
  uint32_t reserved;
  void *impl;
} pic_instance;

typedef long (*pic_create_instance_fn)(pic_instance *instance, long type);
typedef void (*pic_dispose_instance_fn)(pic_instance *instance);
typedef long (*pic_printer_specifies_fn)(pic_instance *instance, void *printer_type,
                                         const unsigned char *printer_name);

static int fail(const char *stage, const char *detail) {
  fprintf(stderr, "{\"ok\":false,\"stage\":\"%s\",\"detail\":\"%s\"}\n", stage, detail);
  return 1;
}

int main(int argc, char *argv[]) {
  const char *framework_path = DEFAULT_PIC_COMMON;
  void *framework;
  pic_create_instance_fn create_instance;
  pic_dispose_instance_fn dispose_instance;
  pic_printer_specifies_fn printer_specifies;
  pic_instance instance;
  long create_status;
  long specify_status = 0;
  unsigned char printer_type[4096];
  unsigned char printer_name[512];
  size_t changed = 0;
  size_t index;
  int specify = 0;
  int pic3_direct = 0;

  if (argc > 3) {
    return fail("arguments", "usage: picctl [PICCommon-path] | picctl specify QUEUE | picctl pic3 QUEUE");
  }
  if (argc == 3) {
    if (strcmp(argv[1], "specify") != 0 && strcmp(argv[1], "pic3") != 0) {
      return fail("arguments", "usage: picctl [PICCommon-path] | picctl specify QUEUE | picctl pic3 QUEUE");
    }
    if (strlen(argv[2]) >= sizeof(printer_name)) {
      return fail("arguments", "queue name exceeds the recovered 512-byte ABI buffer");
    }
    specify = 1;
    pic3_direct = strcmp(argv[1], "pic3") == 0;
    if (pic3_direct) {
      framework_path = DEFAULT_PIC3;
    }
  } else if (argc == 2) {
    framework_path = argv[1];
  }
  framework = dlopen(framework_path, RTLD_LOCAL | RTLD_NOW);
  if (framework == NULL) {
    return fail("dlopen", dlerror());
  }
  create_instance = (pic_create_instance_fn)dlsym(framework, "PIC_CreateInstance");
  dispose_instance = (pic_dispose_instance_fn)dlsym(framework, "PIC_DisposeInstance");
  printer_specifies = (pic_printer_specifies_fn)dlsym(framework, "PIC_PrinterSpecifies");
  if (create_instance == NULL || dispose_instance == NULL || printer_specifies == NULL) {
    dlclose(framework);
    return fail("dlsym", "PICCommon is missing an instance lifecycle symbol");
  }

  memset(&instance, 0, sizeof(instance));
  create_status = create_instance(&instance, EPSON_PRINT_LAYOUT_PIC_INTERNAL_VERSION);
  if (create_status == 0 && instance.impl != NULL && specify) {
    /* PIC_PrinterSpecifies treats this as an opaque output structure. The
     * oversized zeroed buffer confines the unpublicized layout to this
     * process, while remaining large enough for the observed API write. */
    memset(printer_type, 0, sizeof(printer_type));
    memset(printer_name, 0, sizeof(printer_name));
    memcpy(printer_name, argv[2], strlen(argv[2]));
    specify_status = printer_specifies(&instance, printer_type, printer_name);
    for (index = 0; index < sizeof(printer_type); index += 1) {
      changed += printer_type[index] != 0;
    }
  }
  printf(
      "{\"ok\":%s,\"operation\":\"%s\",\"create_status\":%ld,"
      "\"internal_version\":%ld,\"specify_status\":%ld,\"printer_type_nonzero_bytes\":%zu,"
      "\"instance_kind\":%" PRIu32 ",\"instance_impl_present\":%s}\n",
      create_status == 0 && instance.impl != NULL && (!specify || specify_status == 0) ? "true" : "false",
      pic3_direct ? "pic3-create-specify-dispose" :
      (specify ? "create-specify-dispose" : "create-dispose"), create_status,
      EPSON_PRINT_LAYOUT_PIC_INTERNAL_VERSION, specify_status,
      changed, instance.kind, instance.impl != NULL ? "true" : "false");
  if (instance.impl != NULL) {
    dispose_instance(&instance);
  }
  dlclose(framework);
  return create_status == 0 && (!specify || specify_status == 0) ? 0 : 1;
}
