import { DashboardLayout } from "@/components/layouts/DashboardLayout";
import TableWrapper from "@/components/tables/TableWrapper";
import React, { useState } from "react";
import { Column } from "@/components/tables/Table";
import { EPaymentStatus, Payment } from "@/types";
import { Button, Modal, Text, Group } from "@mantine/core";
import { Badge } from "@/components/ui/badge";
import { notifications } from "@mantine/notifications";
import { Trash2 } from "lucide-react";
import useSWR from "swr";
import axios from "@/lib/axios.config";

export default function Payments() {
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [resetting, setResetting] = useState(false);
	const [cleaningUnreal, setCleaningUnreal] = useState(false);
	const [paymentToDelete, setPaymentToDelete] = useState<Payment | null>(null);
	const [deletingRow, setDeletingRow] = useState(false);

	const {
		data: payments,
		error,
		mutate,
		isLoading: loadingPayments,
	} = useSWR("/supports", async (url) => {
		const { data } = await axios.get(url);
		return data?.supports;
	});

	const handleDeleteRow = async () => {
		if (!paymentToDelete?._id) return;
		setDeletingRow(true);
		try {
			const res = await axios.delete(`/supports/${paymentToDelete._id}`);
			notifications.show({
				title: "Deleted",
				message:
					res.data?.message || "Supporter / payment record deleted.",
				color: "green",
			});
			setPaymentToDelete(null);
			mutate();
		} catch (err: any) {
			notifications.show({
				title: "Delete Failed",
				message:
					err?.response?.data?.message || "Failed to delete record.",
				color: "red",
			});
		} finally {
			setDeletingRow(false);
		}
	};

	const columns: Column<Payment>[] = [
		{
			title: "Full Names",
			key: "providedBy.name",
			Element: ({ row }) =>
				row.providedBy?.name ||
				(row.artist
					? row.artist.stageName || `${row.artist.firstName} ${row.artist.lastName}`
					: row.admin?.username || "—"),
		},
		{
			title: "Phone Number",
			key: "providedBy.phoneNumber",
			Element: ({ row }) =>
				row.providedBy?.phoneNumber || row.artist?.phoneNumber || "—",
		},
		{
			title: "Amount",
			key: "amount",
			Element: ({ row }) => (
				<span>
					{row.currency} {row.amount}
				</span>
			),
		},
		{
			title: "Payment Type",
			key: "type",
		},
		{
			title: "Status",
			key: "status",
			Element: ({ row }) => (
				<Badge color={row.status === EPaymentStatus.PAID ? "green" : "red"}>
					{row.status}
				</Badge>
			),
		},
		{
			title: "Date",
			key: "date",
			Element: ({ row }) => (
				<span>{`${row.createdAt?.split("T")[0]} ${
					row.createdAt?.split("T")[1]?.split(".")[0]
				}`}</span>
			),
		},
		{
			title: "Actions",
			key: "actions",
			Element: ({ row }) => (
				<Button
					color="red"
					variant="light"
					size="xs"
					leftSection={<Trash2 size={14} />}
					onClick={() => setPaymentToDelete(row)}
				>
					Delete
				</Button>
			),
		},
	];

	const handleCleanupUnreal = async () => {
		setCleaningUnreal(true);
		try {
			const res = await axios.delete("/supports/admin-cleanup-unreal");
			notifications.show({
				title: "Unreal Supporters Removed",
				message:
					res.data?.message ||
					"Removed all unpaid/unreal supporter records.",
				color: "green",
			});
			mutate();
		} catch (err: any) {
			notifications.show({
				title: "Cleanup Failed",
				message:
					err?.response?.data?.message || "Failed to remove unreal supporters.",
				color: "red",
			});
		} finally {
			setCleaningUnreal(false);
		}
	};

	const handleResetAllPayments = async () => {
		setResetting(true);
		try {
			const res = await axios.post("/supports/admin-reset-payments");
			notifications.show({
				title: "Payments Reset",
				message:
					res.data?.message ||
					"All payments and balances have been reset to 0.",
				color: "green",
			});
			setConfirmOpen(false);
			mutate();
		} catch (err: any) {
			notifications.show({
				title: "Reset Failed",
				message:
					err?.response?.data?.message || "Failed to reset payments.",
				color: "red",
			});
		} finally {
			setResetting(false);
		}
	};

	return (
		<DashboardLayout>
			<div className="mb-4 flex flex-wrap gap-2 justify-end">
				<Button
					color="orange"
					variant="outline"
					loading={cleaningUnreal}
					onClick={handleCleanupUnreal}
				>
					Remove Unreal Supporters
				</Button>
				<Button
					color="red"
					variant="filled"
					onClick={() => setConfirmOpen(true)}
				>
					Reset All Payments to 0
				</Button>
			</div>

			<Modal
				opened={confirmOpen}
				onClose={() => !resetting && setConfirmOpen(false)}
				title="Reset All Payments to 0"
				centered
			>
				<Text size="sm" mb="md">
					This will permanently delete all existing payment records and reset all
					artist and platform balances to 0 RWF. Everyone will need to pay again
					to listen to any song. Are you sure you want to continue?
				</Text>
				<Group justify="flex-end">
					<Button
						variant="default"
						onClick={() => setConfirmOpen(false)}
						disabled={resetting}
					>
						Cancel
					</Button>
					<Button
						color="red"
						loading={resetting}
						onClick={handleResetAllPayments}
					>
						Confirm Reset to 0
					</Button>
				</Group>
			</Modal>

			<Modal
				opened={Boolean(paymentToDelete)}
				onClose={() => !deletingRow && setPaymentToDelete(null)}
				title="Delete Supporter / Payment Record"
				centered
			>
				<Text size="sm" mb="md">
					Are you sure you want to permanently delete this record for{" "}
					<strong>
						{paymentToDelete?.providedBy?.name ||
							paymentToDelete?.artist?.stageName ||
							"this supporter"}
					</strong>{" "}
					({paymentToDelete?.currency} {paymentToDelete?.amount})?
				</Text>
				<Group justify="flex-end">
					<Button
						variant="default"
						onClick={() => setPaymentToDelete(null)}
						disabled={deletingRow}
					>
						Cancel
					</Button>
					<Button
						color="red"
						loading={deletingRow}
						onClick={handleDeleteRow}
					>
						Delete
					</Button>
				</Group>
			</Modal>

			<TableWrapper
				title="Payments"
				description="All payments made on the platform, either support or song purchase"
				columns={columns}
				data={payments}
				loading={loadingPayments}
			/>
		</DashboardLayout>
	);
}
