FROM debian:bookworm-slim

RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        autoconf \
        automake \
        build-essential \
        libcups2-dev \
        libcupsimage2-dev \
        libjpeg-dev \
        libtool \
        libtiff-dev \
        pkg-config \
    && rm -rf /var/lib/apt/lists/*

# Epson's 1.2.24 build files request the older tool names.  Debian 12's
# Automake 1.16 is compatible for this unmodified source tree.
RUN ln -s /usr/bin/aclocal /usr/local/bin/aclocal-1.15 \
    && ln -s /usr/bin/automake /usr/local/bin/automake-1.15

WORKDIR /work
