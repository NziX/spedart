import { showBalanceState } from "@/atoms";
import { useRecoilState } from "recoil";
import ModalLayout from "../ModalLayout";
import { Button } from "../ui/button";
import axios from "@/lib/axios.config";
import useSWR from "swr";
import { Input } from "../ui/input";
import { notifications } from "@mantine/notifications";
import useAuth from "@/hooks/useAuth";
import { useState, useEffect, useRef } from "react";

export default function AritstBalanceModal() {
  const [show, setShow] = useRecoilState(showBalanceState);
  const [amount, setAmount] = useState<number>(0);
  const { artist } = useAuth();
  const [payoutPhone, setPayoutPhone] = useState<string>(
    artist?.paymentInfo?.momo || artist?.phoneNumber || "",
  );
  const [processPending, setProcessPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const phoneInitializedRef = useRef(false);

  const { data: balanceInformation, mutate: refetchBalance } = useSWR(
    show?.show ? "/supports/account-balance" : null,
    async (url) => {
      const { data } = await axios.get(url);
      return data;
    },
  );

  useEffect(() => {
    if (!show?.show) {
      phoneInitializedRef.current = false;
      return;
    }
    setErrorMessage(null);
    refetchBalance();
  }, [show?.show, refetchBalance]);

  useEffect(() => {
    if (show?.show && !phoneInitializedRef.current) {
      const defaultPhone =
        balanceInformation?.defaultPhone ||
        artist?.paymentInfo?.momo ||
        artist?.phoneNumber ||
        "";
      if (defaultPhone) {
        setPayoutPhone(defaultPhone);
        phoneInitializedRef.current = true;
      }
    }
  }, [
    show?.show,
    balanceInformation?.defaultPhone,
    artist?.paymentInfo?.momo,
    artist?.phoneNumber,
  ]);

  const rawBalance = Number(balanceInformation?.balance ?? 0);
  const withdrawableBalance = Math.floor(rawBalance);

  useEffect(() => {
    setAmount(withdrawableBalance);
  }, [withdrawableBalance]);

  const handleSubmit = async () => {
    setErrorMessage(null);
    const wholeAmount = Math.floor(Number(amount));
    if (isNaN(wholeAmount) || wholeAmount < 1) {
      const msg = "Amount must be at least 1 RWF.";
      setErrorMessage(msg);
      return notifications.show({
        title: "Invalid Amount",
        message: msg,
        color: "orange",
      });
    }

    if (wholeAmount > rawBalance) {
      const msg = "Amount can't be greater than your available balance.";
      setErrorMessage(msg);
      return notifications.show({
        title: "Invalid Amount",
        message: msg,
        color: "orange",
      });
    }

    const phoneToUse =
      payoutPhone.trim() ||
      balanceInformation?.defaultPhone ||
      artist?.paymentInfo?.momo ||
      artist?.phoneNumber;
    if (!phoneToUse) {
      const msg = "Add a mobile money phone number to continue.";
      setErrorMessage(msg);
      return notifications.show({
        title: "Invalid Phone Number",
        message: msg,
        color: "orange",
      });
    }

    setProcessPending(true);
    try {
      const res = await axios.post("/supports/withdraw", {
        amount: wholeAmount,
        phoneNumber: phoneToUse,
      });

      notifications.show({
        title: res.data?.pending ? "Withdrawal Initiated" : "Withdrawal Submitted",
        message:
          res.data?.message ||
          "Your withdrawal has been processed successfully.",
        color: res.data?.pending ? "blue" : "green",
      });

      await refetchBalance();
      setProcessPending(false);
      setShow(null);
    } catch (error: any) {
      setProcessPending(false);
      const msg =
        error?.response?.data?.message ??
        "An error occurred when withdrawing";
      setErrorMessage(msg);
      notifications.show({
        title: "Error Withdrawing",
        message: msg,
        color: "red",
      });
    }
  };

  return (
    <ModalLayout open={Boolean(show?.show)} onClose={() => setShow(null)}>
      <div className="py-2 border-b mb-5">
        <h3 className="font-semibold text-lg text-gray-700">
          Your Balance Information
        </h3>
      </div>
      <div className="flex flex-col gap-y-4 space-y-5 mb-10">
        <div className="w-full p-2 border rounded-sm gap-4">
          <div className="mb-4">
            <p className="font-medium text-sm text-gray-600">Current Balance</p>
            <p className="text-green-600 font-bold text-2xl">
              {withdrawableBalance.toLocaleString()} RWF
            </p>
          </div>
          {balanceInformation?.pendingWithdrawal && (
            <p className="mb-4 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              A withdrawal is currently being processed. Please wait until it settles before starting another.
            </p>
          )}
          <div className="space-y-2 mb-4">
            <p className="text-sm font-medium">Enter amount to withdraw (RWF)</p>
            <Input
              name="amount"
              placeholder="Withdrawal amount"
              type="number"
              min={1}
              max={withdrawableBalance}
              value={amount || ""}
              onChange={(e) => setAmount(Number(e?.target?.value))}
            />
          </div>
          <div className="space-y-2 mb-4">
            <p className="text-sm font-medium">Mobile Money Number</p>
            <Input
              name="phoneNumber"
              placeholder="07xxxxxxxx"
              value={payoutPhone}
              onChange={(e) => setPayoutPhone(e?.target?.value)}
            />
          </div>
          {errorMessage && (
            <p className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {errorMessage}
            </p>
          )}
          <Button
            onClick={handleSubmit}
            className="p-2 w-full rounded-sm text-white"
            disabled={processPending || Boolean(balanceInformation?.pendingWithdrawal)}
          >
            {processPending ? "Processing..." : "Withdraw Funds"}
          </Button>
        </div>
        <div className="w-full flex items-center gap-x-3"></div>
      </div>
      <Button
        onClick={() => setShow(null)}
        className="w-full"
        variant={"outline"}
      >
        Close
      </Button>
    </ModalLayout>
  );
}
