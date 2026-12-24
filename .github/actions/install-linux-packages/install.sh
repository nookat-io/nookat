#!/usr/bin/env bash
set -euo pipefail

saved_packages=$1
packages=(
  libwebkit2gtk-4.1-dev
  libappindicator3-dev
  librsvg2-dev
  patchelf
  bubblewrap
  socat
)
seconds_per_download=60

apt_with_limits() {
  sudo timeout "$seconds_per_download" apt-get \
    -o APT::Update::Error-Mode=any \
    -o Acquire::Retries=1 \
    -o Acquire::http::Timeout=15 \
    -o Acquire::https::Timeout=15 \
    "$@"
}

download() {
  apt_with_limits update &&
    apt_with_limits install -y --download-only "${packages[@]}"
}

use_the_main_ubuntu_mirror() {
  sudo grep -rlF azure.archive.ubuntu.com /etc/apt |
    xargs -r sudo sed -i 's/azure\.archive\.ubuntu\.com/archive.ubuntu.com/g'
}

install_saved_packages() {
  compgen -G "$saved_packages/*.deb" > /dev/null &&
    sudo apt-get \
      -o Dir::State::lists="$(mktemp -d)" \
      -o Dir::Cache::pkgcache= \
      -o Dir::Cache::srcpkgcache= \
      install -y "$saved_packages"/*.deb
}

if install_saved_packages; then
  exit 0
fi

if ! download; then
  echo "::warning::The Azure mirror of Ubuntu is slow or down, so the packages come from archive.ubuntu.com"
  use_the_main_ubuntu_mirror
  download
fi

mkdir -p "$saved_packages"
cp /var/cache/apt/archives/*.deb "$saved_packages/"
sudo apt-get install -y --no-download "${packages[@]}"
