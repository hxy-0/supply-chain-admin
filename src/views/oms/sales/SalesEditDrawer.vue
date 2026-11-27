<script setup lang="ts">
import { reactive, ref, shallowRef } from "vue";
import { ElMessage } from "element-plus";
import {
  salesApi,
  type SalesOrder,
  type SalesOrderInput,
  type SalesOrderItemInput
} from "@/api/omsSales";
import { warehouseApi, type Warehouse } from "@/api/wms";
import { pmsRequest, type Id } from "@/api/pms";
import type { PageResult } from "@/api/tms";

const visible = defineModel<boolean>({ default: false });
const props = defineProps<{ order?: SalesOrder }>();
const emit = defineEmits<{ saved: [] }>();
type DraftLine = SalesOrderItemInput & {
  skuCode: string;
  goodsName: string;
};
type Draft = Omit<SalesOrderInput, "expectDeliveryTime" | "items"> & {
  expectDeliveryTime: string;
  items: DraftLine[];
};
const empty = (): Draft => ({
  warehouseId: undefined,
  customerName: "",
  customerPhone: "",
  receiverName: "",
  receiverPhone: "",
  receiverProvince: "",
  receiverCity: "",
  receiverDistrict: "",
  receiverAddress: "",
  expectDeliveryTime: "",
  remark: "",
  version: undefined,
  items: []
});
const form = reactive<Draft>(empty());
const busy = shallowRef(false);
const warehouses = ref<Warehouse[]>([]);
const skus = ref<{ sku: { skuId: Id; skuCode: string; name: string } }[]>([]);
const skuId = shallowRef<Id>();
const heading = "编辑销售订单";
async function searchWarehouses(name = "") {
  try {
    warehouses.value = (
      await warehouseApi.page({ name, status: 0, pageNum: 1, pageSize: 100 })
    ).records;
  } catch (error) {
    notify(error);
  }
}
async function searchSkus(skuCode = "") {
  try {
    skus.value = (
      await pmsRequest<
        PageResult<{ sku: { skuId: Id; skuCode: string; name: string } }>
      >("get", "/skus", undefined, {
        skuCode,
        isEnable: 1,
        pageNum: 1,
        pageSize: 50
      })
    ).records;
  } catch (error) {
    notify(error);
  }
}
function addLine() {
  const sku = skus.value.find(
    row => String(row.sku.skuId) === String(skuId.value)
  )?.sku;
  if (!sku) {
    ElMessage.error("请先选择商品");
    return;
  }
  if (form.items.some(row => String(row.skuId) === String(sku.skuId))) {
    ElMessage.error("商品已添加");
    return;
  }
  if (form.items.length >= 200) {
    ElMessage.error("每单最多 200 行");
    return;
  }
  form.items.push({
    skuId: sku.skuId,
    skuCode: sku.skuCode,
    goodsName: sku.name,
    unit: "件",
    quantity: 1,
    warehouseId: undefined
  });
  skuId.value = undefined;
}
function opened() {
  Object.assign(form, empty());
  skuId.value = undefined;
  if (props.order) {
    const order = props.order;
    Object.assign(form, {
      warehouseId: order.warehouseId,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      receiverName: order.receiverName,
      receiverPhone: order.receiverPhone,
      receiverProvince: order.receiverProvince,
      receiverCity: order.receiverCity,
      receiverDistrict: order.receiverDistrict,
      receiverAddress: order.receiverAddress,
      expectDeliveryTime: String(order.expectDeliveryTime),
      remark: order.remark,
      version: order.version,
      items: order.items.map(row => ({
        skuId: row.skuId,
        skuCode: row.skuCode,
        goodsName: row.goodsName,
        unit: row.unit,
        quantity: row.quantity,
        warehouseId: row.warehouseId
      }))
    });
  }
  void searchWarehouses();
  void searchSkus();
}
function notify(error: unknown) {
  ElMessage.error(error instanceof Error ? error.message : "操作失败");
}
async function save() {
  if (
    !form.warehouseId ||
    !form.customerName.trim() ||
    !form.customerPhone.trim() ||
    !form.receiverName.trim() ||
    !form.receiverPhone.trim() ||
    !form.receiverProvince.trim() ||
    !form.receiverCity.trim() ||
    !form.receiverAddress.trim() ||
    !form.expectDeliveryTime ||
    !form.items.length
  ) {
    ElMessage.error("请补全履约仓、客户、收货地址、期望送达与商品明细");
    return;
  }
  const cmd: SalesOrderInput = {
    ...form,
    receiverDistrict: form.receiverDistrict?.trim() || undefined,
    expectDeliveryTime: Number(form.expectDeliveryTime),
    items: form.items.map(row => ({
      skuId: row.skuId,
      unit: row.unit,
      quantity: row.quantity,
      warehouseId: row.warehouseId || undefined
    }))
  };
  busy.value = true;
  try {
    if (props.order) await salesApi.update(props.order.salesOrderId, cmd);
    else await salesApi.create(cmd);
    visible.value = false;
    emit("saved");
    ElMessage.success("草稿已保存");
  } catch (error) {
    notify(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <el-drawer
    v-model="visible"
    :title="heading"
    size="min(850px, 95vw)"
    :close-on-click-modal="false"
    :before-close="
      done => {
        if (!busy) done();
      }
    "
    destroy-on-close
    @open="opened"
  >
    <el-form label-width="105px" :disabled="busy" @submit.prevent="save">
      <p class="section-title">基础信息</p>
      <el-form-item label="默认履约仓" required
        ><el-select
          v-model="form.warehouseId"
          filterable
          remote
          :remote-method="searchWarehouses"
          placeholder="行未指定仓时使用"
          style="width: 260px"
          ><el-option
            v-for="warehouse in warehouses"
            :key="warehouse.id"
            :value="warehouse.id"
            :label="warehouse.name" /></el-select
      ></el-form-item>
      <el-row :gutter="12">
        <el-col :span="12"
          ><el-form-item label="客户名称" required
            ><el-input
              v-model="form.customerName"
              maxlength="100" /></el-form-item
        ></el-col>
        <el-col :span="12"
          ><el-form-item label="客户电话" required
            ><el-input
              v-model="form.customerPhone"
              maxlength="32" /></el-form-item
        ></el-col>
      </el-row>
      <p class="section-title">收货信息</p>
      <el-row :gutter="12">
        <el-col :span="8"
          ><el-form-item label="省份" required
            ><el-input
              v-model="form.receiverProvince"
              maxlength="64" /></el-form-item
        ></el-col>
        <el-col :span="8"
          ><el-form-item label="城市" required
            ><el-input
              v-model="form.receiverCity"
              maxlength="64" /></el-form-item
        ></el-col>
        <el-col :span="8"
          ><el-form-item label="区县"
            ><el-input
              v-model="form.receiverDistrict"
              maxlength="64" /></el-form-item
        ></el-col>
      </el-row>
      <el-form-item label="详细地址" required
        ><el-input
          v-model="form.receiverAddress"
          maxlength="255" /></el-form-item
      >
      <el-row :gutter="12">
        <el-col :span="12"
          ><el-form-item label="收货人" required
            ><el-input
              v-model="form.receiverName"
              maxlength="100" /></el-form-item
        ></el-col>
        <el-col :span="12"
          ><el-form-item label="收货电话" required
            ><el-input
              v-model="form.receiverPhone"
              maxlength="32" /></el-form-item
        ></el-col>
      </el-row>
      <el-form-item label="期望送达" required
        ><el-date-picker
          v-model="form.expectDeliveryTime"
          type="datetime"
          format="YYYY-MM-DD HH:mm:ss"
          value-format="x"
      /></el-form-item>
      <el-form-item label="备注"
        ><el-input
          v-model="form.remark"
          type="textarea"
          maxlength="512"
          show-word-limit
      /></el-form-item>
      <p class="section-title">
        商品明细（行可选指定履约仓，确认后按仓拆分为履约单）
      </p>
      <el-form-item label="商品" required
        ><el-select
          v-model="skuId"
          filterable
          remote
          :remote-method="searchSkus"
          placeholder="搜索 SKU 编码"
          style="width: 330px"
          ><el-option
            v-for="row in skus"
            :key="row.sku.skuId"
            :value="row.sku.skuId"
            :label="row.sku.skuCode + ' · ' + row.sku.name" /></el-select
        ><el-button @click="addLine">添加</el-button></el-form-item
      >
      <el-table :data="form.items" row-key="skuId">
        <el-table-column prop="skuCode" label="SKU" min-width="130" />
        <el-table-column prop="goodsName" label="商品" min-width="130" />
        <el-table-column label="单位" width="90"
          ><template #default="{ row }"
            ><el-input
              v-model="row.unit"
              maxlength="32"
              aria-label="商品单位" /></template
        ></el-table-column>
        <el-table-column label="数量" width="160"
          ><template #default="{ row }"
            ><el-input-number
              v-model="row.quantity"
              :min="1"
              :max="2147483647"
              :precision="0"
              aria-label="销售数量" /></template
        ></el-table-column>
        <el-table-column label="履约仓" min-width="150"
          ><template #default="{ row }"
            ><el-select
              v-model="row.warehouseId"
              clearable
              filterable
              placeholder="跟随默认仓"
              ><el-option
                v-for="warehouse in warehouses"
                :key="warehouse.id"
                :value="warehouse.id"
                :label="warehouse.name" /></el-select></template
        ></el-table-column>
        <el-table-column width="70"
          ><template #default="{ $index }"
            ><el-button link type="danger" @click="form.items.splice($index, 1)"
              >移除</el-button
            ></template
          ></el-table-column
        >
      </el-table>
    </el-form>
    <template #footer
      ><el-button :disabled="busy" @click="visible = false">取消</el-button
      ><el-button type="primary" :loading="busy" @click="save"
        >保存草稿</el-button
      ></template
    >
  </el-drawer>
</template>

<style scoped>
.section-title {
  padding-left: 8px;
  margin: 4px 0 16px;
  font-weight: 600;
  line-height: 1.3;
  border-left: 3px solid var(--el-color-primary);
}
</style>
