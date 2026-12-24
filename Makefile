HALO_DIR ?= ../halo

.PHONY: setup check

# 链接 halo 源码：插件的类型声明、协议测试与打包都用其中的 SDK。
setup:
	@test -d "$(HALO_DIR)/app/sdk" || { echo "找不到 halo 源码：$(HALO_DIR)，可传 HALO_DIR=<路径>"; exit 1; }
	ln -sfn "$(HALO_DIR)" .halo

check:
	bash check.sh
